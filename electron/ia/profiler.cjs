/*
 * Perfilador automático de pontos fortes e fracos (item 33, fatia 17.5).
 *
 * Cinco eixos, de 0 a 1: raciocinio, codigo, ferramentas (tool use/JSON), velocidade (TTFT) e visaoContexto (visão,
 * contexto longo e português). Três camadas, da mais barata para a mais cara:
 *   1) Capability Probe: o que o próprio catálogo diz (modalidades, context_length, supported_parameters) + o nome
 *      (r1/think → raciocínio, coder/codestral → código, vl/vision → visão, 8b/flash/instant → velocidade).
 *   2) A telemetria viva (health-meter): TTFT medido e JSON quebrado corrigem velocidade e ferramentas.
 *   3) Micro-benchmark: três perguntas curtíssimas (JSON exato, conta simples, resposta em português), só em modelos
 *      grátis, no máximo PROBES_DIA por dia, em segundo plano. Cada acerto puxa o eixo para cima; cada erro, para baixo.
 */
const EIXOS = ['raciocinio', 'codigo', 'ferramentas', 'velocidade', 'visaoContexto'];
const PROBES_DIA = 6;
const PROBE_VALE = 7 * 86400000; // um modelo é sondado de novo depois de 7 dias

const clamp = (n) => Math.max(0, Math.min(1, Math.round(n * 100) / 100));

/** Camada 1: o perfil que o catálogo e o nome do modelo sugerem. */
function perfilEstatico(m = {}) {
  const id = String(m.id || '').toLowerCase();
  const nome = `${id} ${String(m.name || '').toLowerCase()}`;
  const mods = (m.architecture && m.architecture.input_modalities) || [];
  const params = Array.isArray(m.supported_parameters) ? m.supported_parameters : [];
  const ctx = Number(m.context_length) || 0;
  const tam = /(\d{1,5}(?:\.\d{1,4})?)b\b/.exec(nome);
  const bilhoes = tam ? Number(tam[1]) : null;
  const p = { raciocinio: 0.5, codigo: 0.5, ferramentas: 0.4, velocidade: 0.5, visaoContexto: 0.4 };
  if (/\b(r1|think|thinking|reason|qwq|o\d|ultra|nemotron|deepseek)\b|-r1|reasoning/.test(nome)) p.raciocinio += 0.3;
  if (/coder|codestral|devstral|code/.test(nome)) p.codigo += 0.35;
  if (params.includes('tools') || params.includes('tool_choice')) p.ferramentas += 0.35;
  if (params.includes('response_format') || params.includes('structured_outputs')) p.ferramentas += 0.15;
  if (mods.includes('image') || /\b(vl|vision|vlm)\b|-vl/.test(nome)) p.visaoContexto += 0.3;
  if (ctx >= 128000) p.visaoContexto += 0.15;
  if (/flash|instant|mini|small|lite|haiku|8b|7b|3b/.test(nome)) p.velocidade += 0.3;
  if (bilhoes !== null && bilhoes >= 70) { p.raciocinio += 0.1; p.velocidade -= 0.15; }
  if (bilhoes !== null && bilhoes < 4) { p.raciocinio -= 0.2; p.ferramentas -= 0.15; }
  return Object.fromEntries(EIXOS.map((e) => [e, clamp(p[e])]));
}

/** Camada 2: corrige com o que foi medido (TTFT, JSON quebrado, sucesso). */
function combinar(estatico, saude, sonda) {
  const p = { ...estatico };
  if (saude && Number.isFinite(saude.ttft)) {
    // 300 ms ou menos = 1; 6 s ou mais = 0,1; no meio, em escala logarítmica.
    const v = 1 - (Math.log(Math.max(300, saude.ttft)) - Math.log(300)) / (Math.log(6000) - Math.log(300)) * 0.9;
    p.velocidade = clamp(0.3 * p.velocidade + 0.7 * v);
  }
  if (saude && Number.isFinite(saude.eJson)) p.ferramentas = clamp(p.ferramentas * (1 - 0.6 * saude.eJson));
  if (sonda && typeof sonda === 'object') {
    for (const e of EIXOS) if (Number.isFinite(sonda[e])) p[e] = clamp(0.4 * p[e] + 0.6 * sonda[e]);
  }
  return p;
}

/** Os dois eixos mais fortes e o mais fraco (para o Raio-X). */
function fortesEFracos(perfil) {
  const ord = EIXOS.map((e) => [e, perfil[e]]).sort((a, b) => b[1] - a[1]);
  return { fortes: ord.slice(0, 2).filter(([, v]) => v >= 0.6).map(([e]) => e), fracos: ord.slice(-1).filter(([, v]) => v < 0.5).map(([e]) => e) };
}

// Camada 3: as perguntas do micro-benchmark e como corrigir cada uma (sem IA para corrigir).
const SONDAS = [
  {
    eixo: 'ferramentas',
    messages: [{ role: 'user', content: 'Responda APENAS com este JSON, sem texto antes ou depois: {"ok":true,"soma":17}' }],
    nota: (t) => { try { const j = JSON.parse(String(t).trim().replace(/^```(?:json)?/, '').replace(/```$/, '').trim()); return j.ok === true && j.soma === 17 ? 1 : 0.4; } catch { return 0; } }
  },
  {
    eixo: 'raciocinio',
    messages: [{ role: 'user', content: 'Um PC tem 3 ventoinhas e cada uma gira a 1200 RPM. Duas passam a girar 300 RPM a menos. Qual é a soma das rotações agora? Responda só o número.' }],
    nota: (t) => (/\b3000\b/.test(String(t).replace(/[.\s](?=\d{3}\b)/g, '')) ? 1 : 0)
  },
  {
    eixo: 'visaoContexto',
    messages: [{ role: 'user', content: 'Em uma frase curta, em português do Brasil: para que serve a pasta temporária do Windows?' }],
    nota: (t) => { const s = String(t).toLowerCase(); const pt = (s.match(/\b(arquivos|serve|para|que|os|uma|temporários?|programas)\b/g) || []).length; const en = (s.match(/\b(the|files|is|used|for|and)\b/g) || []).length; return pt >= 3 && pt > en ? 1 : 0.2; }
  }
];

/**
 * createProfiler({ health, now, perguntarModelo }) — perguntarModelo(provedor, modelo, messages) -> texto (só grátis).
 */
function createProfiler({ health = null, now = Date.now, perguntarModelo = null, estado = {} } = {}) {
  const sondas = estado && typeof estado.sondas === 'object' ? { ...estado.sondas } : {}; // "prov|modelo" -> { at, eixos }
  let dia = estado && estado.dia ? { ...estado.dia } : { d: '', n: 0 };
  const hoje = () => new Date(now()).toISOString().slice(0, 10);

  function perfil(provedor, modelo) {
    const est = perfilEstatico(modelo);
    const k = `${provedor}|${modelo.id}`;
    const s = sondas[k];
    return combinar(est, health ? health.ler(provedor, modelo.id) : null, s && s.eixos);
  }
  const precisaSondar = (provedor, id) => { const s = sondas[`${provedor}|${id}`]; return !s || now() - s.at > PROBE_VALE; };

  /** Um micro-benchmark (no máximo PROBES_DIA por dia). -> eixos medidos, ou null se não pode agora. */
  async function sondar(provedor, modelo) {
    if (typeof perguntarModelo !== 'function') return null;
    if (dia.d !== hoje()) dia = { d: hoje(), n: 0 };
    if (dia.n >= PROBES_DIA || !precisaSondar(provedor, modelo.id)) return null;
    dia.n += 1;
    const eixos = {};
    for (const s of SONDAS) {
      let texto = '';
      try { texto = await perguntarModelo(provedor, modelo.id, s.messages); } catch { texto = ''; } // eslint-disable-line no-await-in-loop
      eixos[s.eixo] = s.nota(texto);
    }
    sondas[`${provedor}|${modelo.id}`] = { at: now(), eixos };
    const chaves = Object.keys(sondas);
    if (chaves.length > 80) for (const k of chaves.slice(0, chaves.length - 80)) delete sondas[k];
    return eixos;
  }
  const snapshot = () => ({ sondas, dia });
  return { perfil, sondar, precisaSondar, snapshot };
}

module.exports = { createProfiler, perfilEstatico, combinar, fortesEFracos, EIXOS, SONDAS, PROBES_DIA };
