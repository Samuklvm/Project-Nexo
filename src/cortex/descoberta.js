/*
 * Cortex → descobertas na internet (rodada 0.11.14, "versão segura", decisão do Samuel em 08/12/2026). Puro: sem rede.
 *
 * Com a IA conectada e o PC parado, no máximo uma vez por dia, o Cortex pesquisa ajustes para as peças e o sistema
 * deste PC numa fonte pública (a API aberta do Stack Exchange, no Super User: grátis, sem chave, feita para apps) e
 * pede para a IA ler os resultados. Cada ideia vira uma de duas coisas:
 *  - um ajuste que o Laboratório JÁ sabe testar (o id tem de estar no catálogo deste sistema): o Cortex agenda o teste
 *    com as travas de sempre (PC parado, volta ao original, ponto de restauração no arriscado);
 *  - uma ideia nova: fica guardada como "ideia de teste" para a Forja (fase 5) transformar em teste de verdade.
 * Nada achado na internet roda direto: a IA só escolhe ids do catálogo; comando, chave de registro ou script que ela
 * escrever é descartado. Só o nome do sistema e do processador saem do PC na busca.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoDescoberta = factory();
}(typeof self !== 'undefined' ? self : this, () => {
  const SOURCE = Object.freeze({ name: 'Super User', api: 'https://api.stackexchange.com/2.3/search/excerpts', site: 'superuser', link: (id) => `https://superuser.com/q/${id}` });
  const MAX_IDEAS = 60;
  const MAX_NEW = 6;

  const clean = (v, max = 300) => String(v == null ? '' : v)
    .replace(/<[^>]*>/g, ' ')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim().slice(0, max);

  /** "Windows 11", "Windows 10" ou "Linux" pelo nome do sistema. */
  function osShort(os) {
    const s = String(os || '');
    const w = s.match(/Windows\s*(1[01]|[78])/i);
    if (w) return `Windows ${w[1]}`;
    if (/linux|ubuntu|fedora|arch|mint|debian|pop!?_?os|steamos/i.test(s)) return 'Linux';
    return /windows/i.test(s) ? 'Windows' : '';
  }
  /** O modelo do processador sem marca registrada e sem frequência ("Ryzen 5 5600X", "Core i7-12700K"). */
  function cpuShort(cpu) {
    const s = String(cpu || '').replace(/\((?:R|TM)\)|®|™/gi, ' ').replace(/\s+/g, ' ');
    const m = s.match(/Ryzen\s+(?:Threadripper\s+)?\d\s+\w+|Core\s*(?:Ultra\s*)?i?\d[-\s]?\w+|Core\s+Ultra\s+\d\s+\w+|Xeon\s+\w+[-\s]?\w*|Pentium\s+\w+|Celeron\s+\w+|Athlon\s+\w+/i);
    return m ? m[0].replace(/\s+/g, ' ').trim() : '';
  }

  /** As buscas do dia (no máximo 3), só com o nome do sistema e do processador. */
  function queries(pc = {}) {
    const os = osShort(pc.os) || 'Windows';
    const cpu = cpuShort(pc.cpu);
    const out = [`${os} games stutter fix`, `${os} power plan performance latency`];
    if (cpu) out.unshift(`${cpu} ${os} performance`);
    return out.slice(0, 3);
  }

  /** Resultados da API do Stack Exchange -> [{ id, title, excerpt, link }]. */
  function parseResults(json) {
    const items = json && Array.isArray(json.items) ? json.items : [];
    const seen = new Set();
    const out = [];
    for (const it of items) {
      const id = Number(it && it.question_id);
      if (!Number.isInteger(id) || id <= 0 || seen.has(id)) continue;
      seen.add(id);
      out.push({ id, title: clean(it.title, 160), excerpt: clean(it.excerpt, 360), link: SOURCE.link(id) });
    }
    return out;
  }

  /** As mensagens para a IA: o PC, os resultados (com o link de cada um) e o catálogo do Laboratório deste sistema. */
  function prompt(pc, results, knobs) {
    const catalog = (Array.isArray(knobs) ? knobs : []).map((k) => `- ${k.id}: ${k.label || k.id} (risco ${k.risk || '?'})`).join('\n');
    const found = (Array.isArray(results) ? results : []).map((r, i) => `[${i + 1}] ${r.title}\n${r.excerpt}\nfonte: ${r.link}`).join('\n\n');
    return [
      { role: 'system', content: 'Você é o Cortex do Nexo Device Care, que cuida de PCs gamer. Você lê resultados de busca e propõe ajustes de desempenho para testar com medição. Responda SÓ com JSON, sem texto fora dele.' },
      { role: 'user', content: `PC: ${osShort(pc && pc.os) || 'Windows'}${cpuShort(pc && pc.cpu) ? `, ${cpuShort(pc.cpu)}` : ''}.

Ajustes que o Laboratório do Nexo já sabe testar neste sistema (use exatamente o id):
${catalog || '(nenhum)'}

Resultados da busca:
${found || '(nenhum)'}

Escolha até ${MAX_NEW} ideias úteis dos resultados. Para cada uma: se ela corresponde a um ajuste do catálogo, ponha o id em "ajuste"; se não, "ajuste": null e descreva em "como" o que mudaria (sem comandos, sem caminhos de registro). "fonte" é o link do resultado de onde veio. Formato:
{"ideias":[{"titulo":"…","porque":"…","ajuste":"id-ou-null","como":"…","fonte":"https://superuser.com/q/…"}]}` }
    ];
  }

  /** O primeiro objeto JSON do texto (a IA às vezes embrulha em ``` ou fala antes). */
  function firstJson(text) {
    const s = String(text || '');
    const start = s.indexOf('{');
    if (start < 0) return null;
    let depth = 0; let inStr = false; let esc = false;
    for (let i = start; i < s.length; i += 1) {
      const c = s[i];
      if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true;
      else if (c === '{') depth += 1;
      else if (c === '}') { depth -= 1; if (depth === 0) { try { return JSON.parse(s.slice(start, i + 1)); } catch { return null; } } }
    }
    return null;
  }

  // Texto que parece comando, caminho de registro ou script: não vira ideia (nada da internet roda direto).
  const LOOKS_LIKE_CODE = /\b(?:reg(?:\.exe)?\s+add|HKLM|HKEY_|HKCU|bcdedit|powercfg\s+-|Set-ItemProperty|New-ItemProperty|sudo\s|echo\s+\d+\s*>|sysctl\s+-w|rm\s+-rf|Invoke-|iex\b|cmd\s*\/c)/i;
  const keyOf = (idea) => (idea.ajuste ? `ajuste:${idea.ajuste}` : `ideia:${idea.titulo.toLowerCase().replace(/[^a-z0-9à-ú]+/gi, ' ').trim()}`);

  /**
   * Lê a resposta da IA. Só fica o que dá para conferir: fonte que estava nos resultados, ajuste que existe no
   * catálogo deste sistema, texto sem cara de comando. -> [{ key, titulo, porque, ajuste, como, fonte, at }]
   */
  function parseIdeas(text, { results = [], knobs = [], now = Date.now() } = {}) {
    const json = firstJson(text);
    const list = json && Array.isArray(json.ideias) ? json.ideias : [];
    const links = new Set((Array.isArray(results) ? results : []).map((r) => r.link));
    const ids = new Set((Array.isArray(knobs) ? knobs : []).map((k) => k.id));
    const out = [];
    const seen = new Set();
    for (const raw of list.slice(0, MAX_NEW * 2)) {
      if (!raw || typeof raw !== 'object') continue;
      const titulo = clean(raw.titulo, 120);
      const porque = clean(raw.porque, 280);
      const como = clean(raw.como, 280);
      const fonte = String(raw.fonte || '').trim();
      if (!titulo || !links.has(fonte)) continue;
      if (LOOKS_LIKE_CODE.test(`${titulo} ${porque} ${como}`)) continue;
      const ajuste = typeof raw.ajuste === 'string' && ids.has(raw.ajuste) ? raw.ajuste : null;
      const idea = { titulo, porque, ajuste, como: ajuste ? '' : como, fonte, at: now };
      idea.key = keyOf(idea);
      if (seen.has(idea.key)) continue;
      seen.add(idea.key);
      out.push(idea);
      if (out.length >= MAX_NEW) break;
    }
    return out;
  }

  /** Junta as ideias novas às guardadas: uma por chave (a mais antiga fica, com a fonte nova se não tinha), no máximo 60. */
  function merge(old, fresh) {
    const map = new Map();
    for (const i of Array.isArray(old) ? old : []) if (i && i.key) map.set(i.key, i);
    for (const i of Array.isArray(fresh) ? fresh : []) if (i && i.key && !map.has(i.key)) map.set(i.key, i);
    return [...map.values()].sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0)).slice(0, MAX_IDEAS);
  }

  return { SOURCE, MAX_IDEAS, MAX_NEW, osShort, cpuShort, queries, parseResults, prompt, firstJson, parseIdeas, merge };
}));
