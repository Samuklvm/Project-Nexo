/*
 * Escudo de energia (v0.11.18, item 68): o PC não dorme no meio de algo que a pessoa mandou fazer e, quando dorme
 * mesmo assim (tampa fechada, botão, "Suspender"), o Nexo deixa tudo no original antes.
 *
 * createPowerShield({ blocker, registrar, now, prazoMs, tetoMs }) →
 *   segurar(motivo)   impede a suspensão por inatividade até a função devolvida ser chamada (a tela pode apagar)
 *   durante(motivo, f) o mesmo, em volta de uma função
 *   aoDormir(nome, f) f(restanteMs) roda quando o PC vai dormir, na ordem em que foi registrada
 *   dormir()          roda tudo isso dentro do prazo → { ms, feitos, falhas, semTempo }
 *   status()          { segurando, motivos }
 *
 * Só o que a PESSOA começou segura o PC acordado. O Cortex não: ele trabalha com o PC parado, e se segurasse o PC
 * nunca mais dormiria. O teste dele é cortado em dormir(), como o de todo mundo.
 *
 * Por que dormir() é síncrono: o Windows espera a resposta ao aviso de suspensão (PBT_APMSUSPEND) por cerca de 2 s e
 * suspende assim que ela chega. Uma promessa terminaria depois de o PC acordar. Por isso cada tarefa recebe quanto
 * tempo resta do prazo de 1,2 s e o que não couber fica para a volta (a trava do laboratório continua valendo).
 */
'use strict';

const PRAZO_MS = 1200;
/** Nenhuma tarefa passa disto: um "solta" esquecido não pode deixar o PC acordado para sempre. */
const TETO_MS = 3 * 60 * 60 * 1000;

function createPowerShield({ blocker = null, registrar = () => {}, now = Date.now, agendar = setTimeout, cancelar = clearTimeout, prazoMs = PRAZO_MS, tetoMs = TETO_MS } = {}) {
  const donos = new Map(); // id → { motivo, timer }
  const tarefas = [];
  let serial = 0;
  let bloqueio = null;

  function acertar() {
    try {
      if (donos.size && bloqueio === null && blocker) bloqueio = blocker.start('prevent-app-suspension');
      else if (!donos.size && bloqueio !== null) { const id = bloqueio; bloqueio = null; blocker?.stop(id); }
    } catch (erro) { registrar(`o sistema recusou o pedido para não dormir: ${erro?.message || erro}`); }
  }

  function segurar(motivo) {
    serial += 1;
    const id = serial;
    const soltar = () => {
      const dono = donos.get(id);
      if (!dono) return;
      cancelar(dono.timer);
      donos.delete(id);
      acertar();
    };
    const timer = agendar(() => { registrar(`${motivo} segurou o PC acordado por tempo demais; soltei`); soltar(); }, tetoMs);
    timer?.unref?.();
    donos.set(id, { motivo: String(motivo), timer });
    acertar();
    return soltar;
  }

  async function durante(motivo, f) {
    const soltar = segurar(motivo);
    try { return await f(); } finally { soltar(); }
  }

  const aoDormir = (nome, f) => { tarefas.push({ nome, f }); };

  function dormir() {
    const inicio = now();
    const out = { ms: 0, feitos: [], falhas: [], semTempo: [] };
    for (const { nome, f } of tarefas) {
      const resta = prazoMs - (now() - inicio);
      if (resta <= 0) { out.semTempo.push(nome); continue; }
      try { f(resta); out.feitos.push(nome); } catch (erro) { out.falhas.push(`${nome}: ${erro?.message || erro}`); }
    }
    out.ms = now() - inicio;
    if (out.falhas.length || out.semTempo.length) registrar(`antes de dormir ficou faltando: ${[...out.falhas, ...out.semTempo.map((nome) => `${nome} (sem tempo)`)].join('; ')}`);
    return out;
  }

  return { segurar, durante, aoDormir, dormir, status: () => ({ segurando: bloqueio !== null, motivos: [...donos.values()].map((d) => d.motivo) }) };
}

module.exports = { PRAZO_MS, TETO_MS, createPowerShield };
