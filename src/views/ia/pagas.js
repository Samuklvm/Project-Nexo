/*
 * Ajustes → IA na nuvem → Chaves pagas (0.11.18, itens 34, 36, 37 e 38): o teto do mês e o do dia, quanto já foi, a
 * virada de preço anunciada e quanto custaria um mês em dois perfis de uso.
 *
 * As chaves pagas (OpenAI, Google, Anthropic) só entram quando todos os grátis falham, e o Nexo soma o custo de cada
 * resposta para nunca passar do teto (electron/ia/teto-gasto.cjs). As contas vêm prontas do processo principal; aqui é
 * só HTML. cartao(s, ctx) é puro: ctx = { t, esc, money, num, dia, hora, icone, status }.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.NexoIaPagas = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const EXEMPLO = { openai: 'sk-…', anthropic: 'sk-ant-…', googlepago: 'AIza…' };

  /** O que o teto diz agora, numa frase. A frase de "bloqueado" muda se o dinheiro acabou ou se a pergunta não cabia. */
  function frase(b, { t, hora }, agora) {
    if (b.nivel === 'desligado') return { texto: t('settings.ia.cap.off'), aviso: false };
    if (b.nivel === 'bloqueado') return { texto: t(b.fracao >= 1 ? 'settings.ia.cap.over' : 'settings.ia.cap.held'), aviso: true };
    if (b.nivel === 'dia') return { texto: t('settings.ia.cap.day', { time: hora(viradaDoDia(agora)) }), aviso: true };
    if (b.nivel === 'alerta') return { texto: t('settings.ia.cap.near'), aviso: true };
    return { texto: t(b.desempate ? 'settings.ia.cap.okTie' : 'settings.ia.cap.ok'), aviso: false };
  }
  /** O limite de tokens volta na meia-noite do horário universal (o mesmo dia que o processo principal usa). */
  const viradaDoDia = (agora) => (Math.floor(agora / 86400000) + 1) * 86400000;

  function teto(b, ctx, agora) {
    const { t, esc, money, num } = ctx;
    const { texto, aviso } = frase(b, ctx, agora);
    const medidor = b.capUsd > 0
      ? `<div><meter class="ia-cap-meter" min="0" max="1" value="${Number(b.fracao) || 0}" data-nivel="${esc(b.nivel)}" aria-label="${esc(t('settings.ia.cap.meter'))}"></meter></div>`
      : '';
    const hoje = b.tokensDia > 0 ? t('settings.ia.cap.todayOf', { n: num(b.tokensHoje || 0), max: num(b.tokensDia) }) : t('settings.ia.cap.today', { n: num(b.tokensHoje || 0) });
    const desempate = `<label class="switch"><input type="checkbox" data-byok-on="desempate"${b.desempate ? ' checked' : ''} /><i></i><span><strong>${esc(t('settings.ia.cap.tie'))}</strong><small>${esc(t('settings.ia.cap.tieHelp'))}</small></span></label>`;
    return `${medidor}<p class="${aviso ? 'notes-line warn' : 'muted'}">${esc(texto)}</p>
      <div class="ia-cap-fields" data-ia-form>
        <label class="field"><span>${esc(t('settings.ia.cap.month', { spent: money(b.spentUsd) }))}</span><input data-campo="teto" type="number" min="0" max="1000" step="0.5" value="${Number(b.capUsd) || 0}" /></label>
        <label class="field"><span>${esc(t('settings.ia.cap.tokens'))} ${esc(hoje)}</span><input data-campo="tokens" type="number" min="0" max="100000000" step="10000" value="${Number(b.tokensDia) || 0}" /></label>
        <button class="btn sm" type="button" data-ia="byok-cap">${esc(t('settings.ia.cap.save'))}</button>
      </div>${desempate}`;
  }

  /** A virada de preço já anunciada pelo provedor (item 34): o dia, e quantas vezes o preço muda. */
  const virada = (m, { t, esc, dia, num, money }) => (m.virada
    ? `<p class="notes-line">${esc(t('settings.ia.price.turn', { model: m.label, date: dia(m.virada.em), times: num(m.virada.vezes), before: money(m.virada.antes.in), after: money(m.virada.depois.in) }))}</p>`
    : '');

  function chave(k, ctx) {
    const { t, esc, num } = ctx;
    const nome = esc(k.name);
    if (!k.connected) {
      return `<div class="ia-paid-key" data-ia-form><label class="field"><span>${esc(t('settings.ia.pastePaid', { name: k.name, hint: ctx.dica(k.id) }))}</span><div class="key-row"><input data-campo="chave" type="password" autocomplete="off" placeholder="${EXEMPLO[k.id] || ''}" /><button class="btn sm" type="button" data-ia="prov-key" data-prov="${esc(k.id)}">${esc(t('settings.ia.usarChave'))}</button></div></label>
        <div class="btn-row"><button class="link" type="button" data-ia="prov-keys" data-prov="${esc(k.id)}">${esc(t('settings.ia.ondePegoChave'))}</button></div></div>`;
    }
    const opcoes = k.models.map((m) => `<option value="${esc(m.id)}"${m.id === k.model ? ' selected' : ''}>${esc(t('settings.ia.usMilhaoTokens', { label: m.label, in: num(m.in), out: num(m.out) }))}</option>`).join('');
    const escolhido = k.models.find((m) => m.id === k.model);
    return `<div class="ia-paid-key"><p class="muted"><b>${nome}</b> · ${esc(t('settings.ia.state.on'))}</p>
      ${k.invalid ? `<p class="notes-line warn">${esc(t('settings.ia.chaveFoiRecusadaCole'))}</p>` : ''}${k.persistent ? '' : `<p class="notes-line warn">${esc(t('settings.ia.sistemaNaoTemCofre'))}</p>`}
      <label class="field"><span>${esc(t('settings.ia.modelField'))}</span><span class="select"><select data-byok-model="${esc(k.id)}">${opcoes}</select></span></label>${escolhido ? virada(escolhido, ctx) : ''}
      <div class="btn-row"><button class="btn sm ghost" type="button" data-ia="prov-off" data-prov="${esc(k.id)}">${esc(t('settings.ia.disconnectName', { name: k.name }))}</button></div></div>`;
  }

  /** O custo de um mês num perfil; menos de um centavo não vira "zero". */
  const preco = (usd, { t, money }) => (usd > 0 && usd < 0.01 ? t('settings.ia.sim.less', { usd: money(0.01) }) : money(usd));

  /** O simulador (item 38): todos os modelos, um mês de cada perfil, e o que faz a conta mudar. */
  function simulador(lista, ctx) {
    const { t, esc, num } = ctx;
    const modelos = lista.flatMap((k) => k.models).filter((m) => m.mes && m.mes.jogador && m.mes.entusiasta);
    if (!modelos.length) return '';
    const coluna = (perfil) => `<th scope="col" class="num">${esc(t(`settings.ia.sim.${perfil}`))}<small>${esc(t('settings.ia.sim.asks', { n: num(modelos[0].mes[perfil].perguntas) }))}</small></th>`;
    const celula = (r) => `<td class="num">${esc(preco(r.usd, ctx))}${r.semCache - r.usd >= 0.01 ? `<small>${esc(t('settings.ia.sim.noCache', { usd: ctx.money(r.semCache) }))}</small>` : ''}</td>`;
    const avisos = (m) => m.mes.jogador.alertas.map((a) => (a === 'virada' && m.virada ? t('settings.ia.sim.alert.virada', { date: ctx.dia(m.virada.em) }) : a === 'virada' ? '' : t(`settings.ia.sim.alert.${a}`))).filter(Boolean).join(' ');
    const linhas = modelos.map((m) => { const a = avisos(m); return `<tr><th scope="row">${esc(m.label)}${a ? `<small>${esc(a)}</small>` : ''}</th>${celula(m.mes.jogador)}${celula(m.mes.entusiasta)}</tr>`; }).join('');
    return `<details class="aj-more" data-ia-open="simulador"${ctx.aberto('simulador') ? ' open' : ''}><summary>${esc(t('settings.ia.sim.title'))}</summary><p class="muted">${esc(t('settings.ia.sim.intro'))}</p>
      <div class="ia-raiox-wrap"><table class="ia-raiox ia-sim"><thead><tr><th scope="col">${esc(t('settings.ia.modelField'))}</th>${coluna('jogador')}${coluna('entusiasta')}</tr></thead><tbody>${linhas}</tbody></table></div></details>`;
  }

  function cartao(s, ctx, agora = Date.now()) {
    const lista = Array.isArray(s.paidKeys) ? s.paidKeys : [];
    if (!lista.length) return '';
    const { t, esc, money } = ctx;
    const b = { capUsd: 0, spentUsd: 0, tokensDia: 0, tokensHoje: 0, fracao: 0, nivel: 'desligado', ...s.byok };
    const ligado = lista.some((k) => k.connected) && b.capUsd > 0;
    const rotulo = b.capUsd > 0 ? t('settings.ia.cap.spentOf', { spent: money(b.spentUsd), cap: money(b.capUsd) }) : t('settings.ia.cap.none');
    return `<article class="conn-card" data-brand="ia" data-prov-card="pagos"><header>${ctx.icone}<div><h4>${esc(t('settings.ia.chavesPagas'))}</h4><ul class="conn-brings"><li>${esc(t('settings.ia.openaiGoogleAnthropic'))}</li><li>${esc(t('settings.ia.tetoMes'))}</li></ul></div>${ctx.status(ligado, rotulo)}</header>
      <p class="muted">${esc(t('settings.ia.useSuasChavesPagas'))}</p>
      <p class="notes-line">${esc(t('settings.ia.paidNotice'))}</p>
      ${teto(b, ctx, agora)}${lista.map((k) => chave(k, ctx)).join('')}${simulador(lista, ctx)}</article>`;
  }

  return { cartao, viradaDoDia };
}));
