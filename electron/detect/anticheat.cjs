/*
 * Detector passivo de anti-cheats (v0.11.17, item 44): Vanguard, Easy Anti-Cheat, BattlEye, FACEIT e Ricochet só pela
 * lista de serviços, drivers e nomes de processos. Nunca OpenProcess, nunca ler memória, nunca mexer no serviço:
 * a Fronteira 2 proíbe desativar anti-cheat, e o Nexo só precisa SABER que ele está lá (para não fechar o processo,
 * não testar ajuste de kernel com ele ativo e explicar por que um jogo recusa sobreposições).
 */
const { base } = require('./process-tree.cjs');

const CATALOGO = Object.freeze([
  { id: 'vanguard', nome: 'Riot Vanguard', kernel: true, servicos: ['vgk', 'vgc'], processos: ['vgc', 'vgtray'], drivers: [/^vgk$/i] },
  { id: 'eac', nome: 'Easy Anti-Cheat', kernel: true, servicos: ['easyanticheat', 'easyanticheat_eos'], processos: ['easyanticheat', 'easyanticheat_eos', 'start_protected_game'], drivers: [/^easyanticheat(_eos)?(_sys)?$/i] },
  { id: 'battleye', nome: 'BattlEye', kernel: true, servicos: ['beservice'], processos: ['beservice', 'beservice_x64'], drivers: [/^bedaisy$/i] },
  { id: 'faceit', nome: 'FACEIT', kernel: true, servicos: ['faceit', 'faceitservice'], processos: ['faceit', 'faceitclient', 'faceitservice'], drivers: [/^faceit(driver)?$/i] },
  { id: 'ricochet', nome: 'Ricochet (Call of Duty)', kernel: true, servicos: [], processos: ['randgrid'], drivers: [/^(atvi-)?randgrid/i] }
]);

/**
 * avaliar({ servicos: [{ nome, estado }], drivers: [{ nome, estado }], processos: [{ nome }] })
 *   -> [{ id, nome, kernel, instalado, ativo, sinais: [{ tipo, nome, ativo }] }] só dos que apareceram em algum sinal.
 * "ativo" = serviço/driver rodando ou processo vivo agora; "instalado" = existe, mesmo parado.
 */
function avaliar({ servicos = [], drivers = [], processos = [] } = {}) {
  const rodando = (estado) => /^(running|4)$/i.test(String(estado ?? ''));
  const vivos = new Set((processos || []).map((p) => base(p.nome || p.name)));
  const out = [];
  for (const ac of CATALOGO) {
    const sinais = [];
    let instalado = false;
    let ativo = false;
    for (const s of servicos || []) {
      if (!ac.servicos.includes(String(s.nome || '').toLowerCase())) continue;
      instalado = true;
      ativo ||= rodando(s.estado);
      sinais.push({ tipo: 'servico', nome: String(s.nome), ativo: rodando(s.estado) });
    }
    for (const d of drivers || []) {
      if (!ac.drivers.some((re) => re.test(String(d.nome || '')))) continue;
      instalado = true;
      ativo ||= rodando(d.estado);
      sinais.push({ tipo: 'driver', nome: String(d.nome), ativo: rodando(d.estado) });
    }
    for (const nome of ac.processos) {
      if (!vivos.has(nome)) continue;
      instalado = true;
      ativo = true;
      sinais.push({ tipo: 'processo', nome, ativo: true });
    }
    if (sinais.length) out.push({ id: ac.id, nome: ac.nome, kernel: ac.kernel, instalado, ativo, sinais });
  }
  return out;
}

/** Nomes de serviço e driver que o coletor do Windows pergunta (filtro fechado, nada de listar tudo). */
const NOMES_SERVICO = [...new Set(CATALOGO.flatMap((ac) => ac.servicos))];
const PADROES_DRIVER = ['vgk', 'EasyAntiCheat%', 'BEDaisy', 'FACEIT%', '%randgrid%'];

module.exports = { CATALOGO, avaliar, NOMES_SERVICO, PADROES_DRIVER };
