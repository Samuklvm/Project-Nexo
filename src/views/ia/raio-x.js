/*
 * Ajustes → IA na nuvem → Raio-X do Leque de IAs (item 42, fatia 17.5).
 *
 * Mostra o que o roteador sabe: cada modelo medido (provedor, anel de privacidade), os pontos fortes e fracos nos 5
 * eixos do perfilador, o tempo até a primeira palavra (TTFT, ms), a taxa de acertos e a cota que sobra, e o motivo da
 * última escolha. "Medir agora" roda o micro-benchmark (no máximo 6 modelos por dia, só grátis); "Procurar
 * plataformas" lê as listas oficiais de modelos (sem chave, só as públicas).
 *
 * render(dados, t, tp) é puro (testável); mount() liga no #ia-raiox quando a tela de Ajustes abre.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.NexoIaRaioX = api; api.mount(); }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pct = (n) => Math.round(Number(n) * 100);

  function linha(m, t) {
    const eixos = (lista) => (lista.length ? lista.map((e) => esc(t(`settings.raiox.axis.${e}`))).join(', ') : esc(t('settings.raiox.none')));
    const ttft = Number.isFinite(m.ttftMs) ? esc(t('settings.raiox.ms', { ms: m.ttftMs })) : esc(t('settings.raiox.none'));
    const ok = Number.isFinite(m.sucesso) ? esc(t('settings.raiox.pct', { n: pct(m.sucesso) })) : esc(t('settings.raiox.none'));
    let cota = esc(t('settings.raiox.none'));
    if (m.quarentena) cota = `<span class="warn">${esc(t('settings.raiox.quarantine'))}</span>`;
    else if (Number.isFinite(m.cota)) cota = esc(t('settings.raiox.pct', { n: pct(m.cota) }));
    const anel = esc(t(m.anel === 'com-treino' ? 'settings.raiox.ring.train' : 'settings.raiox.ring.zero'));
    return `<tr data-anel="${esc(m.anel)}"><td><b>${esc(m.nome)}</b><small>${esc(m.provedorNome)} · ${anel}</small></td>`
      + `<td>${eixos(m.fortes || [])}</td><td>${eixos(m.fracos || [])}</td><td class="num">${ttft}</td><td class="num">${ok}</td><td class="num">${cota}</td></tr>`;
  }

  function ultima(u, t) {
    if (!u) return '';
    const motivo = t('settings.raiox.reason', { esp: pct(u.especialidade), vel: pct(u.velocidade), ok: pct(u.sucesso) });
    return `<p class="notes-line">${esc(t('settings.raiox.last', { model: u.modelo, intent: t(`settings.raiox.intent.${u.intencao}`), reason: motivo }))}</p>`;
  }

  /** O modelo deste PC na placa de vídeo: coube inteiro, abriu com uma conversa menor ou ficou parte no processador. */
  function naPlaca(p, t, f) {
    const como = ['camadas', 'conversa'].find((c) => p.cedeu.includes(c)) || 'inteiro';
    return t(`settings.raiox.placa.${como}`, { modelo: p.modelo, usa: f.bytes(p.usa), tem: f.bytes(p.tem), tokens: f.numero(p.conversa), ficam: p.naPlaca, camadas: p.camadas });
  }
  /** A IA deste PC: o programa, quantos modelos, quais já estão na memória e como ela usa a placa. */
  function daqui(l, t, tp, f) {
    if (!l) return '';
    const linhas = [tp('settings.raiox.local', l.modelos, { nome: l.nome, carregados: l.carregados.join(', ') || t('settings.raiox.none') })];
    if (l.placa) linhas.push(naPlaca(l.placa, t, f));
    if (l.devolvida) linhas.push(t('settings.raiox.placa.devolvida', { tamanho: f.bytes(l.devolvida.bytes), modelos: l.devolvida.modelos.join(', '), quando: f.quando(l.devolvida.em) }));
    return linhas.map((x) => `<p class="notes-line">${esc(x)}</p>`).join('');
  }

  function plataformas(lista, t) {
    if (!Array.isArray(lista) || !lista.length) return '';
    const estado = (p) => {
      if (p.rebaixado) return t('settings.raiox.platform.demoted', { why: p.rebaixado });
      if (p.estado === 'ok') return t('settings.raiox.platform.ok', { n: p.modelos.length });
      return t(p.estado === 'precisa-chave' ? 'settings.raiox.platform.key' : 'settings.raiox.platform.off');
    };
    return `<details class="ia-raiox-plat"><summary>${esc(t('settings.raiox.platforms'))}</summary><ul>${lista.map((p) => `<li data-estado="${esc(p.estado)}"><b>${esc(p.nome)}</b> · ${esc(estado(p))}</li>`).join('')}</ul></details>`;
  }

  /** Acerto de primeira das habilidades e dos pedidos com formato combinado (electron/ia/qualidade.cjs). */
  function qualidade(q, t, tp) {
    const itens = q ? [...q.habilidade.map((i) => ({ ...i, tipo: 'skill' })), ...q.pedido.map((i) => ({ ...i, tipo: 'prompt' }))] : [];
    if (!itens.length) return '';
    const nota = (i) => (i.taxa === null ? tp('settings.raiox.quality.few', i.usos, { min: q.minimo }) : tp('settings.raiox.quality.rate', i.usos, { pct: pct(i.taxa) }));
    return `<details class="ia-raiox-plat"><summary>${esc(t('settings.raiox.quality.title'))}</summary><p class="muted">${esc(t('settings.raiox.quality.intro'))}</p>`
      + `<ul>${itens.map((i) => `<li><b>${esc(t(`settings.raiox.${i.tipo}.${i.nome}`))}</b> · ${esc(nota(i))}</li>`).join('')}</ul></details>`;
  }

  /** dados: o ia.raioX() do processo principal (+ plataformas, quando a busca rodou). */
  function render(dados, t, tp, f) {
    const d = dados || {};
    const modelos = Array.isArray(d.modelos) ? d.modelos.filter((m) => m.n > 0 || m.ttftMs !== null) : [];
    const head = ['model', 'strong', 'weak', 'ttft', 'success', 'quota'].map((c) => `<th>${esc(t(`settings.raiox.col.${c}`))}</th>`).join('');
    const tabela = modelos.length
      ? `<div class="ia-raiox-wrap"><table class="ia-raiox"><thead><tr>${head}</tr></thead><tbody>${modelos.map((m) => linha(m, t)).join('')}</tbody></table></div>`
      : `<p class="muted">${esc(t('settings.raiox.empty'))}</p>`;
    return `<article class="conn-card ia-raiox-card"><header><div><h4>${esc(t('settings.raiox.title'))}</h4><p class="muted">${esc(t('settings.raiox.intro'))}</p></div></header>`
      + `${ultima(d.ultima, t)}${daqui(d.local, t, tp, f)}${tabela}${qualidade(d.qualidade, t, tp)}${plataformas(d.plataformas, t)}`
      + `<div class="btn-row"><button class="btn sm ghost" type="button" data-raiox="refresh">${esc(t('settings.raiox.refresh'))}</button>`
      + `<button class="btn sm ghost" type="button" data-raiox="probe">${esc(t('settings.raiox.probe'))}</button>`
      + `<button class="btn sm ghost" type="button" data-raiox="discover">${esc(t('settings.raiox.discover'))}</button></div></article>`;
  }

  function mount() {
    if (typeof document === 'undefined') return;
    const bridge = window.nexoDesktop;
    const ancora = document.getElementById('ia-card');
    if (!ancora || !bridge?.iaRaioX) return;
    const host = document.createElement('div');
    host.id = 'ia-raiox';
    host.className = 'ia-host';
    ancora.after(host);
    const t = (key, vars) => window.NexoI18n?.t(key, vars, key) || key;
    const tp = (key, count, vars) => window.NexoI18n?.tp(key, count, vars, key) || key;
    const f = {
      bytes: (n) => window.NexoI18n.fmtBytes(n), numero: (n) => window.NexoI18n.fmtNumber(n),
      quando: (n) => window.NexoI18n.fmtDate(n, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    };
    let dados = null;
    let plats = null;
    const desenhar = () => { host.innerHTML = render({ ...(dados || {}), plataformas: plats }, t, tp, f); };
    const carregar = async () => { try { dados = await bridge.iaRaioX(); } catch { dados = null; } desenhar(); };
    host.addEventListener('click', async (event) => {
      const b = event.target.closest('[data-raiox]');
      if (!b) return;
      const acao = b.dataset.raiox;
      if (acao === 'refresh') { await carregar(); return; }
      const busy = (on, texto) => { if (typeof window.setButtonBusy === 'function') window.setButtonBusy(b, on, texto); };
      try {
        if (acao === 'probe') {
          busy(true, t('settings.raiox.probing'));
          const r = await bridge.iaPerfilar();
          window.showToast?.(r && r.medidos > 0 ? t('settings.raiox.probeDone', { n: r.medidos }) : t('settings.raiox.probeNone'));
        }
        if (acao === 'discover') { busy(true, t('settings.raiox.discovering')); plats = await bridge.iaDescobrir(); }
      } catch { /* o botão volta; a tela continua com o que tinha */ } finally { busy(false); }
      await carregar();
    });
    window.Nexo?.on?.('view', (view) => { if (view === 'settings') void carregar(); });
    window.Nexo?.on?.('ia', () => carregar());
    desenhar();
  }

  return { render, mount };
}));
