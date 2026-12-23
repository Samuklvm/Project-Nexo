/*
 * A fluidez no relatório da sessão (0.11.20, itens 25, 26, 28 e 47): a nota, a hora em que o ritmo mudou, a comparação
 * com as últimas sessões do jogo e o antes e depois do último ajuste. As contas vêm prontas do Cortex (ciclos/fluidez.cjs).
 */
(window.NexoPartes = window.NexoPartes || {})['view-sessions/fluidez'] = function instalar(ctx) {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const { bridge, clock, dec } = ctx;
  const CEDO = 300; // antes disso ainda é menu, carregamento e a primeira cena
  const paragrafo = (texto) => `<p>${escapeHtml(texto)}</p>`;
  const quanto = (pct) => dec(Math.abs(pct), Math.abs(pct) < 10 ? 1 : 0);

  function mudouNoMeio(f) {
    const queda = f.trocas.find((x) => x.s >= CEDO && x.depois > x.antes && x.durou >= 120);
    return [
      queda ? t('cortex.fluidez.queda', { quando: clock(queda.s), antes: dec(1000 / queda.antes, 0), depois: dec(1000 / queda.depois, 0), durou: clock(queda.durou) }) : null,
      f.engasgos ? t('cortex.fluidez.engasgos', { quando: clock(f.engasgos.s), vezes: dec(f.engasgos.depois), antes: dec(f.engasgos.antes) }) : null
    ].filter(Boolean);
  }

  function contraAsUltimas(d) {
    if (!d) return null;
    if (d.pct < 5) return plural('cortex.fluidez.igual', d.sessoes);
    const chave = { local: 'tudo', dispersao: 'variacao', forma: 'cauda' }[d.parte];
    return `${t(`cortex.fluidez.${chave}.${d.pior ? 'pior' : 'melhor'}`, { pct: quanto(d.pctMedia) })} ${plural('cortex.fluidez.comparado', d.sessoes)}`;
  }

  const NOME = { 0.5: 'comum', 0.9: 'lento', 0.99: 'ruim', 0.999: 'pior' };
  const nomeDe = (p) => (NOME[p] ? t(`cortex.fluidez.quadro.${NOME[p]}`) : t('cortex.fluidez.quadro.decimo', { pct: dec(p * 100, 0) }));
  function linhaDaMudanca(l) {
    const lado = Math.abs(l.pct) < 0.5 ? t('cortex.fluidez.mesmo') : t(l.pct > 0 ? 'cortex.fluidez.maisLento' : 'cortex.fluidez.maisRapido', { pct: quanto(l.pct) });
    const certeza = l.de === null || (Math.abs(l.pct) < 0.5 && !l.certo) ? '' : t(l.certo ? 'cortex.fluidez.certo' : 'cortex.fluidez.sorte');
    return `<tr><th>${escapeHtml(nomeDe(l.p))}</th><td>${escapeHtml(lado)}</td><td>${escapeHtml(certeza)}</td></tr>`;
  }
  const tabela = (linhas) => `<table class="exp"><tbody>${linhas.map(linhaDaMudanca).join('')}</tbody></table>`;

  function antesEDepois(m) {
    if (!m) return '';
    const poucas = m.linhas[0].de === null;
    // O outro jogo é o controle: se a diferença entre os dois é certa em alguma posição, a mudança foi deste jogo.
    const controle = m.controle ? t(m.controle.linhas.some((l) => l.certo) ? 'cortex.fluidez.soAqui' : 'cortex.fluidez.igualNoOutro', { jogo: m.controle.jogo }) : null;
    return `<h4>${escapeHtml(t('cortex.fluidez.antesDepois', { ajuste: m.titulo }))}</h4>
      <p class="muted">${escapeHtml(t('cortex.fluidez.quantasSessoes', { antes: m.antes, depois: m.depois }))}${poucas ? ` ${escapeHtml(t('cortex.fluidez.poucas'))}` : ''}</p>
      ${tabela(m.linhas.filter((l) => NOME[l.p]))}
      <details><summary>${escapeHtml(t('cortex.fluidez.verTudo'))}</summary>${tabela(m.linhas)}</details>
      ${controle ? paragrafo(controle) : ''}`;
  }

  function fluidezHtml(f) {
    const frases = [...mudouNoMeio(f), contraAsUltimas(f.distancia)].filter(Boolean);
    return `<h4>${escapeHtml(t('cortex.fluidez.titulo'))}</h4>
      ${Number.isFinite(f.indice) ? `<p><strong>${escapeHtml(t('cortex.fluidez.nota', { nota: f.indice }))}</strong> <span class="muted">${escapeHtml(t('cortex.fluidez.notaExplica'))}</span></p>` : ''}
      ${frases.map(paragrafo).join('')}${antesEDepois(f.mudanca)}`;
  }

  /** Preenche o espaço da fluidez no relatório aberto; `pronta` é a leitura que já veio com a sessão. */
  async function mostrarFluidez(id, pronta) {
    const lugar = document.getElementById('rep-fluidez');
    if (!lugar) return;
    let f = pronta;
    if (f === undefined) { try { f = (await bridge?.cortexSessionGet?.(id))?.fluidez; } catch { f = null; } }
    if (f && lugar.isConnected) lugar.innerHTML = fluidezHtml(f);
  }
  Object.assign(ctx, { mostrarFluidez });
};
