/*
 * Cortex → de onde vêm as descobertas (0.11.19, fatia 19.3, item 44). Puro: sem rede, vale na tela e no processo principal.
 *
 *  - Super User: perguntas e respostas da comunidade (qualquer sistema);
 *  - Microsoft Learn: a documentação oficial do Windows;
 *  - NVIDIA: as notas do driver mais novo (PC com GeForce e Windows);
 *  - kernel.org e ArchWiki: a documentação do kernel e o manual mais completo de ajuste fino (Linux).
 *
 * AMD e Intel não têm uma lista de notas de driver feita para programas, só páginas que mudam de endereço: ficam de fora.
 *
 * Cada fonte tem os endereços que ela pode ter. A IA só cita um link que veio da busca, e a tela só abre um que passe por
 * fonteDe: um endereço inventado, ou trocado no caminho, não abre.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoFontes = factory();
}(typeof self !== 'undefined' ? self : this, () => {
  const FONTES = Object.freeze([
    { id: 'superuser', nome: 'Super User', oficial: false, host: 'superuser.com', caminho: /^\/q\/\d{1,12}$/ },
    { id: 'microsoft', nome: 'Microsoft Learn', oficial: true, host: 'learn.microsoft.com', caminho: /^\/[a-z]{2}-[a-z]{2}\/[\w./-]{1,300}$/i },
    { id: 'nvidia', nome: 'NVIDIA', oficial: true, host: 'www.nvidia.com', caminho: /^\/[\w./-]{1,200}$/i },
    { id: 'kernel', nome: 'kernel.org', oficial: true, host: 'docs.kernel.org', caminho: /^\/[\w./-]{1,200}\.html$/i },
    { id: 'archwiki', nome: 'ArchWiki', oficial: false, host: 'wiki.archlinux.org', caminho: /^\/title\/[\w.,:()/%'+-]{1,200}$/i }
  ].map((f) => Object.freeze(f)));

  /** De qual fonte é este link, ou null (e então ele não é citado nem aberto). */
  function fonteDe(link) {
    let u;
    try { u = new URL(String(link || '')); } catch { return null; }
    if (u.protocol !== 'https:' || u.username || u.password || u.port || String(link).length > 500) return null;
    return FONTES.find((f) => f.host === u.hostname && f.caminho.test(u.pathname)) || null;
  }

  const ENTIDADES = { quot: '"', '#39': "'", apos: "'", lt: '<', gt: '>', nbsp: ' ', amp: '&' };
  /** Texto de fora sem HTML e numa linha só. O "&amp;" sai junto com os outros: "&amp;lt;" continua sendo texto. */
  const limpo = (v, max = 300) => String(v == null ? '' : v)
    .replace(/<[^<>]{0,500}>/g, ' ')
    .replace(/&(#39|quot|apos|lt|gt|nbsp|amp);/g, (_t, n) => ENTIDADES[n])
    .replace(/\s+/g, ' ').trim().slice(0, max);

  const achado = (titulo, trecho, link) => {
    const title = limpo(titulo, 160);
    return title && fonteDe(link) ? { id: link, title, excerpt: limpo(trecho, 360), link } : null;
  };

  /* ---------- o que perguntar: um assunto por dia, para a busca de amanhã não repetir a de hoje ---------- */
  const doDia = (lista, dia) => lista[((Math.trunc(dia) % lista.length) + lista.length) % lista.length];
  const MICROSOFT = Object.freeze(['game mode and background activity performance', 'processor power management performance boost settings', 'graphics hardware accelerated GPU scheduling', 'reduce input latency display presentation games', 'network adapter interrupt moderation latency', 'memory compression and paging performance']);
  const ARCH = Object.freeze(['improving performance', 'gaming', 'CPU frequency scaling', 'zram', 'power management', 'solid state drive', 'realtime process management']);
  const KERNEL = Object.freeze(['admin-guide/sysctl/vm', 'admin-guide/pm/cpufreq', 'admin-guide/mm/transhuge', 'cpu']);

  /** A página do kernel do dia; a do processador depende de quem o fez. */
  function paginaDoKernel(cpu, dia) {
    const p = doDia(KERNEL, dia);
    if (p !== 'cpu') return p;
    return /amd|ryzen|athlon|epyc/i.test(String(cpu || '')) ? 'admin-guide/pm/amd-pstate' : 'admin-guide/pm/intel_pstate';
  }
  const buscaMicrosoft = (sistema, dia) => `${sistema} ${doDia(MICROSOFT, dia)}`;
  const buscaArch = (dia) => doDia(ARCH, dia);

  /* ---------- o que voltou ---------- */
  /** Microsoft Learn: { results: [{ title, content, contentUrl }] }, ou só a lista. */
  function lerMicrosoft(json) {
    const lista = Array.isArray(json) ? json : (json && (json.results || json.result)) || [];
    if (!Array.isArray(lista)) return [];
    return lista.map((r) => r && achado(r.title, r.content || r.excerpt, String(r.contentUrl || r.url || ''))).filter(Boolean);
  }
  /** ArchWiki: a busca do MediaWiki. As páginas traduzidas terminam em "(Español)", "(简体中文)": fica só a original. */
  function lerArch(json) {
    const lista = json && json.query && Array.isArray(json.query.search) ? json.query.search : [];
    return lista.filter((r) => r && typeof r.title === 'string' && !r.title.endsWith(')'))
      .map((r) => achado(r.title, r.snippet, `https://wiki.archlinux.org/title/${encodeURIComponent(r.title.replaceAll(' ', '_')).replaceAll('%2F', '/')}`)).filter(Boolean);
  }

  const REGUA = /^([=\-~^"*+#])\1{2,}\s*$/;
  const TEMA = /latenc|performance|throughput|responsiv|frequenc|swap|stall|energy|power|boost|reclaim|fault/gi;
  const PROSA = /^(?!\.\.|[:|+*-]|\d+\.)[^\s]/; // fora: diretivas, campos, tabelas, listas e blocos recuados
  /**
   * Kernel: o texto-fonte (.rst) de uma página -> as seções que mais falam de desempenho, cada uma com o próprio link.
   * Uma seção é um título com uma régua embaixo; o trecho é a prosa dela, sem tabela, código nem diretiva.
   */
  function lerKernel(rst, pagina) {
    const linhas = String(rst || '').split(/\r?\n/);
    const secoes = [];
    let atual = null;
    for (let i = 0; i < linhas.length; i += 1) {
      const titulo = linhas[i].trim();
      if (titulo && PROSA.test(linhas[i]) && !REGUA.test(titulo) && REGUA.test(linhas[i + 1] || '')) {
        atual = { titulo: titulo.replaceAll('`', ''), prosa: [] };
        secoes.push(atual);
        i += 1;
      } else if (atual && PROSA.test(linhas[i]) && !REGUA.test(titulo)) atual.prosa.push(titulo);
    }
    return secoes.map((s, ordem) => {
      const prosa = s.prosa.join(' ').replace(/``?|\[\d+\]_/g, '');
      const ancora = s.titulo.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const item = prosa.length >= 80 ? achado(s.titulo, prosa, `https://docs.kernel.org/${pagina}.html#${ancora}`) : null;
      return item && { item, nota: (`${s.titulo} ${prosa.slice(0, 600)}`.match(TEMA) || []).length, ordem };
    }).filter((x) => x && x.nota > 0).sort((a, b) => b.nota - a.nota || a.ordem - b.ordem).slice(0, 5).map((x) => x.item);
  }

  /** Um de cada fonte por vez, até n: nenhuma fonte ocupa a lista inteira. */
  function intercalar(listas, n) {
    const out = [];
    const vistos = new Set();
    for (let i = 0; out.length < n && listas.some((l) => i < l.length); i += 1) {
      for (const lista of listas) {
        const r = lista[i];
        if (r && !vistos.has(r.link) && out.length < n) { vistos.add(r.link); out.push(r); }
      }
    }
    return out;
  }

  return { FONTES, fonteDe, limpo, achado, buscaMicrosoft, buscaArch, paginaDoKernel, lerMicrosoft, lerArch, lerKernel, intercalar };
}));
