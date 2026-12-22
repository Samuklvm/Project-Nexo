/*
 * Cortex · o cientista noturno (v0.11.19, fatia 19.1): uma vez por noite, com o PC parado e na tomada, ele relê os
 * últimos 14 dias em vez do último minuto. Puro: recebe os minutos e os eventos e devolve o que mudou e o que se repete.
 *
 *  - impedimento(estado): a hora certa. Quem desliga o PC à noite não fica sem: passadas 36 h da última vez, vale
 *    qualquer hora em que ele esteja parado.
 *  - oQueMudou(minutos, agora): os últimos 7 dias ao lado dos 7 anteriores. Cada dia vira UM número (a mediana), porque
 *    minutos vizinhos dizem quase a mesma coisa e contá-los um a um daria certeza falsa. Só conta como mudança o que
 *    passa do efeito mínimo E do teste de permutação exato (p ≤ 1% por medida). Simulado num PC
 *    em que nada muda e os dias variam muito: menos de um alarme falso por mês, e o achado só vira lembrança, nunca ação.
 *  - oQueRepete(eventos, agora): a mesma lentidão em três dias diferentes ou mais.
 */
'use strict';

const { DAY, HOT_C, MIN, finite } = require('./ciclos/comum.cjs');

const HORA = 60 * MIN;
const PARADO_S = 1800;
const DESCANSO = 20 * HORA;
const ATRASADO = 36 * HORA;
const MINUTOS_DIA = 60; // abaixo disso, o dia não representa o uso
const DIAS_MIN = 5; // de cada lado: com menos, nem o resultado mais extremo chega a 1%
const P_MAX = 0.01;
const REPETE_DIAS = 3;

const noite = (t) => { const h = new Date(t).getHours(); return h >= 22 || h < 7; };
/** estado: { agora, ultimaEm, idleSec, bateria, tempC } -> null quando pode; senão, o motivo. */
function impedimento(e) {
  if (e.bateria) return 'bateria';
  if (!finite(e.idleSec) || e.idleSec < PARADO_S) return 'em-uso';
  if (finite(e.tempC) && e.tempC >= HOT_C) return 'quente';
  const passou = finite(e.ultimaEm) && e.ultimaEm <= e.agora ? e.agora - e.ultimaEm : Infinity;
  if (passou < DESCANSO) return 'ja-fez';
  return noite(e.agora) || passou >= ATRASADO ? null : 'de-dia';
}

/** A temperatura depende da carga: parado e trabalhando são contas separadas, para um dia de jogo não virar "esquentou". */
const MEDIDAS = Object.freeze([
  { id: 'calorLeve', campo: 'cpuTemp', un: '°C', minimo: 2, serve: (r) => finite(r.cpu) && r.cpu < 30 },
  { id: 'calorCarga', campo: 'cpuTemp', un: '°C', minimo: 2, serve: (r) => finite(r.cpu) && r.cpu >= 60 },
  { id: 'memoria', campo: 'mem', un: '%', minimo: 5 },
  { id: 'processador', campo: 'cpu', un: '%', minimo: 5 },
  { id: 'placa', campo: 'gpu', un: '%', minimo: 5 }
]);

const media = (vs) => vs.reduce((s, v) => s + v, 0) / vs.length;
const mediana = (vs) => { const o = [...vs].sort((a, b) => a - b); const m = o.length >> 1; return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2; };
const diaDe = (t) => { const d = new Date(t); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); };

/** Map dia -> mediana, só dos dias com minutos bastantes. */
function medianasPorDia(minutos, { campo, serve }) {
  const dias = new Map();
  for (const r of minutos) {
    if (!finite(r[campo]) || (serve && !serve(r))) continue;
    const d = diaDe(r.t);
    if (!dias.has(d)) dias.set(d, []);
    dias.get(d).push(r[campo]);
  }
  return new Map([...dias].filter(([, vs]) => vs.length >= MINUTOS_DIA).map(([d, vs]) => [d, mediana(vs)]));
}
const porDia = (minutos, m) => [...medianasPorDia(minutos, m).values()];

/** A chance de a diferença entre as médias ser só a ordem dos dias: conta todas as divisões possíveis (7 e 7 = 3.432). */
function permutacao(antes, depois) {
  const todos = [...antes, ...depois];
  const total = todos.reduce((s, v) => s + v, 0);
  const k = depois.length;
  const outros = antes.length;
  const dif = (soma) => Math.abs(soma / k - (total - soma) / outros);
  const visto = dif(depois.reduce((s, v) => s + v, 0)) - 1e-9;
  let casos = 0;
  let extremos = 0;
  const andar = (i, faltam, soma) => {
    if (!faltam) { casos += 1; if (dif(soma) >= visto) extremos += 1; return; }
    for (let j = i; j <= todos.length - faltam; j += 1) andar(j + 1, faltam - 1, soma + todos[j]);
  };
  andar(0, k, 0);
  return extremos / casos;
}

const um = (v) => Math.round(v * 10) / 10;
/** -> [{ id, un, antes, agora, dias }], do efeito maior para o menor */
function oQueMudou(minutos, agora) {
  const corte = agora - 7 * DAY;
  const velhos = minutos.filter((r) => r.t >= corte - 7 * DAY && r.t < corte);
  const novos = minutos.filter((r) => r.t >= corte);
  const out = [];
  for (const m of MEDIDAS) {
    const a = porDia(velhos, m).slice(-7);
    const b = porDia(novos, m).slice(-7);
    if (a.length < DIAS_MIN || b.length < DIAS_MIN) continue;
    const efeito = media(b) - media(a);
    if (Math.abs(efeito) < m.minimo || permutacao(a, b) > P_MAX) continue;
    out.push({ id: m.id, un: m.un, antes: um(media(a)), agora: um(media(b)), dias: b.length, peso: Math.abs(efeito) / m.minimo });
  }
  return out.sort((x, y) => y.peso - x.peso).map(({ peso: _, ...r }) => r);
}

/** eventos 'lentidao' dos 14 dias -> [{ sintoma, programa, vezes, dias }], até 3 */
function oQueRepete(eventos) {
  const grupos = new Map();
  for (const e of eventos) {
    const sintoma = e.data?.kind;
    if (typeof sintoma !== 'string' || !sintoma) continue;
    const programa = typeof e.data.culprit === 'string' ? e.data.culprit.slice(0, 80) : '';
    const chave = `${sintoma}|${programa}`;
    const g = grupos.get(chave) || { sintoma, programa, vezes: 0, dias: new Set() };
    g.vezes += 1;
    g.dias.add(diaDe(e.at));
    grupos.set(chave, g);
  }
  return [...grupos.values()].map((g) => ({ ...g, dias: g.dias.size })).filter((g) => g.dias >= REPETE_DIAS).sort((a, b) => b.dias - a.dias || b.vezes - a.vezes).slice(0, 3);
}

/** O que já foi contado nos últimos 7 dias não é notícia. */
const assinatura = { mudou: (m) => `${m.id}:${m.agora > m.antes ? 'sobe' : 'desce'}`, repete: (r) => `${r.sintoma}|${r.programa}` };

// ---------- a síntese feita com o PC parado (sleep-time compute) ----------

const { SISTEMA } = require('./lembrancas.js');
const { numerosConferem } = require('./agenda.cjs');
const LINHAS_MAX = 8;

/** Pede à IA o resumo do que ela já sabe do PC, para a Conversa receber pronto de manhã. */
function pedidoSintese(pacote, achados = []) {
  const extra = achados.length ? `\n\nO que notei relendo os últimos 14 dias:\n${achados.map((l) => `- ${l}`).join('\n').slice(0, 1500)}` : '';
  return [
    { role: 'system', content: SISTEMA },
    { role: 'user', content: `O que eu sei deste PC:\n${String(pacote).slice(0, 6000)}${extra}\n\nQuando a pessoa abrir a conversa, vou precisar disso pronto. Escreva de 3 a ${LINHAS_MAX} linhas, cada uma começando com "- ", ligando os fatos acima: o que é normal neste PC, o que está mudando, o que já foi provado ou descartado e o que ainda não sei. Só números que estão acima, sem calcular números novos. O que é suspeita, chame de suspeita.` }
  ];
}
/** -> as linhas que se sustentam: linha com número que não está nos dados cai; com menos de duas, nada vale. */
function lerSintese(resposta, mensagens) {
  const fonte = mensagens.filter((m) => m.role === 'user').map((m) => m.content).join('\n');
  const linhas = String(resposta || '').split('\n').map((l) => l.trim()).filter((l) => /^[-*•]\s/.test(l))
    .map((l) => l.slice(1).replace(/\*\*/g, '').trim().slice(0, 300)).filter((l) => l.length >= 12 && numerosConferem(l, fonte)).slice(0, LINHAS_MAX);
  return linhas.length >= 2 ? linhas : [];
}

module.exports = { ATRASADO, DESCANSO, MEDIDAS, PARADO_S, assinatura, diaDe, impedimento, lerSintese, medianasPorDia, oQueMudou, oQueRepete, pedidoSintese, permutacao };
