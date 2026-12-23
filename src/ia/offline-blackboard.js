/*
 * O Cortex respondendo sem IA nenhuma (0.11.19, itens 40 e 49): o último degrau da queda Online → IA local → sem IA.
 * Puro: quem chama entrega o mesmo contexto que iria para a IA (jarvis.cjs) e a pergunta; sai o texto em Markdown.
 *
 * É um quadro (blackboard) em três passos:
 *  1. FONTES: cada uma olha um pedaço da memória e pendura no quadro o que sabe, com assunto, peso e firmeza. O peso sai
 *     do próprio número (92% de memória pesa mais que 40%), então a mesma pergunta muda de resposta quando o PC muda.
 *  2. Controle: descobre o assunto da pergunta e escolhe o que pesa mais para ele. Sem dado, diz que não tem.
 *  3. Redação: resposta, o que a sustenta e o próximo passo, com frases de t() preenchidas pelo que foi medido.
 *
 * Nada aqui inventa, e nada aqui age: pedido de ação continua só com a IA (electron/ia-tools/). O que é suspeita sai
 * marcado como pista, a mesma regra de ouro da IDENTITY.
 */
'use strict';

const { t, tp, fmtDate, fmtList, fmtNumber, fmtPercent } = require('../i18n.js');

const LIMIAR = { cpu: 85, mem: 85, quente: 90 };
const MAX_APOIO = 3;
/** O assunto e a sala do Nexo que mede aquilo (a chave do nome dela, que vira botão embaixo da resposta). */
const SALAS = {
  temperatura: 'cortex.room.sessoes.name', travada: 'cortex.room.sessoes.name', lentidao: 'cortex.room.analise.name',
  memoria: 'cortex.room.analise.name', disco: 'cortex.room.saude.name', telaAzul: 'cortex.room.saude.name',
  internet: 'cortex.room.saude.name', programas: 'cortex.room.investigacoes.name', propostas: 'cortex.room.laboratorio.name',
  sabe: 'cortex.room.investigacoes.name', investigando: 'cortex.room.investigacoes.name', pecas: 'nav.hardware'
};
const TEMAS = Object.keys(SALAS);
const TEMAS_DA_MEDIDA = { calorLeve: ['temperatura'], calorCarga: ['temperatura'], memoria: ['memoria', 'lentidao'], processador: ['lentidao'], placa: ['lentidao', 'travada'] };
/** Siglas que valem em qualquer idioma; o resto das palavras vem de cortex.offline.termos.<assunto>. */
const UNIVERSAIS = { temperatura: ['°c'], travada: ['fps', 'stutter'], lentidao: ['cpu', 'lag'], memoria: ['ram'], disco: ['ssd', 'hdd', 'nvme'], telaAzul: ['bsod'], internet: ['ping', 'wi-fi', 'wifi', 'dns'], pecas: ['hardware', 'gpu'] };
const IDEIAS = { descobriu: 'sabe', lento: 'lentidao', proposta: 'propostas', investigando: 'investigando' }; // as sugestões da tela

const finito = (v) => typeof v === 'number' && Number.isFinite(v);
const lista = (v, n) => (Array.isArray(v) ? v.slice(0, n) : []);
/** Texto que veio de fora (nome de programa, título): uma linha, curto e sem marca de Markdown. */
const limpo = (v, n = 80) => (typeof v === 'string' ? v.replace(/[\s*`|[\]<>]+/g, ' ').trim().slice(0, n) : '');
const maiuscula = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const semPonto = (s) => { let n = s.length; while (n > 0 && '.。'.includes(s[n - 1])) n -= 1; return s.slice(0, n); };
const dia = (at) => fmtDate(at, { day: '2-digit', month: '2-digit' });
const pct = (v) => fmtPercent(v / 100);
const grau = (v) => fmtNumber(v, { maximumFractionDigits: 1 });
const f = (id, vars) => t(`cortex.offline.fato.${id}`, vars);

/** minúsculas e sem acento, para comparar palavras. */
const chato = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const SEM_ESPACO = /[\u3040-\u30ff\u3400-\u9fff\u1100-\u11ff\uac00-\ud7af]/; // japonês, chinês e coreano
/** O termo aparece no texto? Nos idiomas com espaço, só no começo de uma palavra ("ram" não casa com "programa"). */
function cita(texto, termo) {
  if (SEM_ESPACO.test(termo)) return texto.includes(termo);
  for (let i = texto.indexOf(termo); i >= 0; i = texto.indexOf(termo, i + 1)) if (i === 0 || !/[\p{L}\p{N}]/u.test(texto[i - 1])) return true;
  return false;
}
const termosDe = (tema) => [...t(`cortex.offline.termos.${tema}`, '').split(/[,、،，]/).map((x) => chato(x).trim()), ...(UNIVERSAIS[tema] || [])].filter((x) => x.length > 1);

/** Os assuntos da pergunta, do mais citado ao menos. Vazio: ela não fala de nada que o Cortex mede. */
function temasDe(pergunta) {
  const q = chato(pergunta);
  if (!q.trim()) return [];
  const pronta = Object.keys(IDEIAS).find((id) => chato(t(`cortex.conversa.ideia.${id}`)) === q.trim());
  if (pronta) return [IDEIAS[pronta]];
  return TEMAS.map((tema) => ({ tema, n: termosDe(tema).filter((x) => cita(q, x)).length })).filter((x) => x.n).sort((a, b) => b.n - a.n).map((x) => x.tema);
}

/* ---------- 1. As fontes: cada uma pendura no quadro o que sabe ---------- */
const FONTES = {
  agora({ pc }, por) {
    if (!pc) return;
    const [cpu, mem] = [pc.cpuUse, pc.memUse];
    if (finito(cpu) && cpu >= LIMIAR.cpu) por(['lentidao', 'travada'], 60 + cpu / 5, f('cpuAlta', { cpu: pct(cpu) }), 'pista');
    if (finito(mem) && mem >= LIMIAR.mem) por(['lentidao', 'memoria', 'travada'], 60 + mem / 5, f('memAlta', { mem: pct(mem) }), 'pista');
    if (finito(cpu) && finito(mem) && cpu < LIMIAR.cpu && mem < LIMIAR.mem) por(['lentidao', 'memoria'], 40, f('folga', { cpu: pct(cpu), mem: pct(mem) }));
    if (finito(pc.tempMax)) {
      const quente = pc.tempMax >= LIMIAR.quente;
      por(quente ? ['temperatura', 'lentidao', 'travada'] : ['temperatura'], quente ? 85 : 55, f(quente ? 'tempAlta' : 'tempAgora', { temp: grau(pc.tempMax) }), quente ? 'pista' : 'medida');
    }
  },
  pecas({ pc }, por) {
    const cpu = limpo(pc && pc.cpu);
    if (cpu && finito(pc.ramGb)) por(['pecas'], 60, f('pecas', { cpu, ram: fmtNumber(Math.round(pc.ramGb)), sistema: limpo(pc.os, 60) || '?' }));
    if (pc && finito(pc.ramGb)) por(['memoria'], 20, f('ram', { ram: fmtNumber(Math.round(pc.ramGb)) }));
  },
  sismografo({ sismografo: s }, por) {
    if (!s || !s.temp || !finito(s.temp.p50) || !finito(s.temp.p99)) return;
    por(['temperatura'], 50, f('carga', { p50: grau(s.temp.p50), p99: grau(s.temp.p99) }));
    const r = lista(s.regimes, 1)[0];
    if (r && finito(r.at) && finito(r.antes) && finito(r.depois)) por(['temperatura'], 70, f(r.dir === 'sobe' ? 'esquentou' : 'esfriou', { dia: dia(r.at), antes: grau(r.antes), depois: grau(r.depois) }), r.dir === 'sobe' ? 'pista' : 'medida');
  },
  /** As contas da noite (src/cortex/consolidador.cjs): o normal deste PC, o que mudou de patamar e o que anda junto. */
  normal({ retrato: r, sismografo: s }, por) {
    if (!r) return;
    const medida = (id) => t(`cortex.cientista.medida.${id}`);
    const valor = (v, un) => (un === '%' ? pct(v) : `${grau(v)} ${un}`);
    for (const m of lista(r.medidas, 6)) {
      const temas = TEMAS_DA_MEDIDA[m && m.id];
      if (!temas || !finito(m.p50) || !finito(m.p95) || (m.id === 'calorCarga' && s && s.temp)) continue; // o sismógrafo já conta essa
      por(temas, 46, f('normal', { medida: medida(m.id), p50: valor(m.p50, m.un), p95: valor(m.p95, m.un) }));
    }
    for (const v of lista(r.viradas, 3)) {
      const temas = TEMAS_DA_MEDIDA[v && v.id];
      if (temas && finito(v.desde)) por([...temas, 'sabe'], 68, f('virada', { dia: dia(v.desde), medida: medida(v.id), antes: valor(v.antes, v.un), depois: valor(v.depois, v.un) }), 'pista');
    }
    for (const l of lista(r.ligacoes, 2)) {
      const [a, b] = [limpo(l && l.de), limpo(l && l.para)];
      if (a && b) por(['sabe', ...temasDe(`${a} ${b}`)], 36, f('juntos', { a: maiuscula(a), b }), 'pista');
    }
    if (r.acerto && finito(r.acerto.taxa)) por(['sabe'], 32, tp('cortex.offline.fato.acerto', r.acerto.n, { taxa: pct(r.acerto.taxa * 100) }));
  },
  travadas({ incidentes }, por) {
    lista(incidentes, 3).filter((x) => x && finito(x.at)).forEach((x, i) => {
      const sinais = lista(x.sinais, 2).map((s) => semPonto(limpo(s, 160))).filter(Boolean);
      const vars = { dia: dia(x.at), sinais: sinais.join('; ') };
      por(x.jogo ? ['travada'] : ['travada', 'lentidao'], 58 - i * 6 + (sinais.length ? 8 : 0), f(sinais.length ? 'travada' : 'travadaMuda', vars), sinais.length ? 'pista' : 'medida');
    });
  },
  programas({ culpados }, por, pergunta) {
    const todos = lista(culpados, 5).map((r) => ({ nome: limpo(r && r.name, 60), n: Number(r && r.events) || 0 })).filter((r) => r.nome && r.n > 0);
    if (!todos.length) return;
    // A pessoa citou um deles pelo nome: a resposta é sobre ele.
    const citado = todos.find((r) => cita(pergunta, chato(r.nome.replace(/\.exe$/i, ''))));
    if (citado) por(TEMAS, 95, tp('cortex.offline.fato.programa', citado.n, { nome: citado.nome }), 'pista', true);
    else por(['programas', 'lentidao'], 56, f('programas', { programas: fmtList(todos.slice(0, 3).map((r) => tp('cortex.offline.vezes', r.n, { nome: r.nome }))) }), 'pista');
  },
  investigacoes({ investigacoes }, por) {
    lista(investigacoes, 6).forEach((i, k) => {
      const sintoma = limpo(i && i.sintoma);
      if (!sintoma) return;
      const vars = { sintoma: maiuscula(sintoma), causa: limpo(i.vencedor), dia: finito(i.at) ? dia(i.at) : '?' };
      const temas = temasDe(sintoma);
      if (i.status !== 'concluida') por(['investigando', 'sabe', ...temas], 62 - k * 3, f(i.status === 'aguardando' ? 'esperaVoce' : 'investigando', vars));
      else if (i.veredito === 'apoiada' && vars.causa) por(['sabe', ...temas, ...temasDe(vars.causa)], 90 - k * 3, f('provado', vars), 'provado');
      else if (i.veredito === 'correlacionada' && vars.causa) por(['sabe', ...temas], 52 - k * 3, f('junto', vars), 'pista');
      else por(['sabe', ...temas], 30 - k * 3, f('semCausa', vars));
    });
  },
  propostas({ propostas }, por) {
    const TEXTO = { provada: ['propProvada', 80], proposta: ['propNova', 60], misto: ['propMista', 35], 'sem-ganho': ['propSemGanho', 30], aplicada: ['propAplicada', 40] };
    lista(propostas, 8).forEach((p, k) => {
      const [id, peso] = TEXTO[p && p.status] || [];
      const titulo = limpo(p && p.title, 100);
      if (id && titulo) por(['propostas', ...(p.status === 'provada' ? ['sabe', 'lentidao'] : [])], peso - k, f(id, { titulo }), p.status === 'provada' ? 'provado' : 'medida');
    });
  },
  imunidade({ imunidade: im }, por) {
    if (!im || !finito(im.at)) return;
    lista(im.avisos, 3).map((x) => limpo(x, 220)).filter(Boolean).forEach((x, k) => por(['sabe', ...temasDe(x)], 66 - k * 4, x));
    const ssd = lista(im.ssd, 2).map((x) => limpo(x, 60)).filter(Boolean);
    if (ssd.length) por(['disco'], 55, f('discos', { discos: fmtList(ssd) }));
    if (finito(im.telasAzuis)) por(['telaAzul'], im.telasAzuis ? 75 : 45, tp('cortex.offline.fato.telasAzuis', im.telasAzuis));
  },
  analise({ analise: a }, por) {
    if (!a || !finito(a.at)) return;
    const sinais = lista(a.sinais, 4).map((x) => limpo(x, 60)).filter(Boolean);
    por(['lentidao', 'sabe'], sinais.length ? 48 : 25, f(sinais.length ? 'verificacao' : 'verificacaoLimpa', { dia: dia(a.at), sinais: fmtList(sinais) }), sinais.length ? 'pista' : 'medida');
  },
  memoria({ aprendizado, stats, lembrancas }, por, pergunta) {
    if (aprendizado && finito(aprendizado.days) && aprendizado.days > 0) por(['sabe'], 28, tp('cortex.offline.fato.observando', aprendizado.days));
    if (stats && finito(stats.provadas) && stats.provadas > 0) por(['sabe'], 44, tp('cortex.offline.fato.provadas', stats.provadas), 'provado');
    // cortex.lembrar completa a lista com o que é recente: só entra a que fala do assunto ou repete uma palavra da pergunta.
    const palavras = pergunta.split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 5);
    lista(lembrancas, 4).forEach((l, k) => {
      const texto = limpo(l && l.texto, 220);
      const comum = palavras.some((w) => cita(chato(texto), w));
      if (texto && finito(l.at)) por(comum ? TEMAS : temasDe(texto), 34 - k * 4, f('lembranca', { dia: dia(l.at), texto: semPonto(texto) }));
    });
  }
};

/** O quadro cheio: [{ temas, peso, texto, firmeza: 'provado' | 'medida' | 'pista', citado }]. citado: a pergunta deu o nome dele. */
function quadro(contexto, pergunta = '') {
  const c = contexto && typeof contexto === 'object' ? contexto : {};
  const fatos = [];
  const por = (temas, peso, texto, firmeza = 'medida', citado = false) => { if (texto) fatos.push({ temas: [...new Set(temas)], peso, texto, firmeza, citado }); };
  const q = chato(pergunta);
  for (const fonte of Object.values(FONTES)) { try { fonte(c, por, q); } catch { /* um pedaço torto da memória não cala os outros */ } }
  return fatos;
}

/** 2. O controle: o que vale para estes assuntos, do mais pesado ao mais leve, sem repetir frase. */
function escolher(fatos, temas) {
  const principal = temas[0];
  const vale = (x) => (temas.length ? x.temas.some((tema) => temas.includes(tema)) : x.peso >= 25);
  const nota = (x) => x.peso + (principal && x.temas[0] === principal ? 15 : 0);
  const vistos = new Set();
  return fatos.filter(vale).sort((a, b) => nota(b) - nota(a)).filter((x) => !vistos.has(x.texto) && vistos.add(x.texto)).slice(0, 1 + MAX_APOIO);
}

/**
 * 3. A resposta. ctx: o contexto do jarvis.cjs; anterior: a pergunta de antes ("e agora?" continua no assunto dela).
 * -> { text, temas, fatos: quantos entraram }
 */
function responder({ ctx, pergunta = '', anterior = '' } = {}) {
  const fatos = quadro(ctx, pergunta);
  let temas = temasDe(pergunta);
  if (!temas.length && fatos.some((x) => x.citado)) temas = ['programas'];
  if (!temas.length && String(pergunta).trim().split(/\s+/).length <= 4) temas = temasDe(anterior);
  const tema = temas[0] || null;
  const usados = escolher(fatos, temas);
  const passo = (id) => t(`cortex.offline.passo.${id}`, { sala: t(SALAS[id]) });
  if (!usados.length) {
    const vazio = tema ? t('cortex.offline.semDado', { assunto: t(`cortex.offline.assunto.${tema}`) }) : t('cortex.offline.semMemoria');
    return { text: [vazio, passo(tema || 'lentidao')].join('\n\n'), temas, fatos: 0 };
  }
  const [abre, apoio] = tema ? [usados[0].texto, usados.slice(1)] : [t('cortex.offline.geral'), usados];
  const partes = [abre];
  if (apoio.length) partes.push(apoio.map((x) => `- ${x.texto}`).join('\n'));
  if (usados.some((x) => x.firmeza === 'pista') && !usados.some((x) => x.firmeza === 'provado')) partes.push(t('cortex.offline.pista'));
  if (tema) partes.push(passo(tema));
  return { text: partes.join('\n\n'), temas, fatos: usados.length };
}

/** O motivo curto da queda, para a nota embaixo da resposta: o id de cortex.offline.motivo.<id>. */
const MOTIVOS = { desconectado: 'desconectado', 'cota-diaria': 'cota', 'sem-credito': 'cota', 'por-minuto': 'ocupado', ocupado: 'ocupado', limite: 'ocupado', chave: 'chave', 'sem-modelo': 'ocupado' };
const motivoDe = (kind) => MOTIVOS[kind] || 'outro';

module.exports = { FONTES, TEMAS, motivoDe, quadro, responder, temasDe };
