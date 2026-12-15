/*
 * Cortex · sala Saúde: o diário da manutenção sozinha e as atualizações que chegam do Cortex.
 * Parte de src/views/cortex/.
 */
(function () {
  const cx = window.__nexoCortexView;
  if (!cx) return;
  const { bridge, has, noteCortexLab, renderDot, soon } = cx;
  const HEALTH_TITLE = { 'otimizar-unidade': 'Otimizar a unidade', sfc: 'Verificar arquivos do sistema (SFC)' };
  const MODE_NAME = { pedir: 'Pedir antes de testar', sozinho: 'Testar sozinho com o PC parado' };
  /*
   * O Cortex fez uma manutenção sozinho: Diário de alterações (sem volta: é a ferramenta do sistema) e Atividade, com o
   * modo real. Também a cortada no meio (a unidade pode ter mudado em parte). O id da última posta no Diário fica no
   * armazenamento local: o que aconteceu com a janela fechada entra quando o app abre (catchUpHealthJournal).
   */
  const HEALTH_JOURNAL_KEY = 'nexo-saude-diario-ate';
  const journaledUpTo = () => { try { return Number(localStorage.getItem(HEALTH_JOURNAL_KEY)) || 0; } catch { return 0; } };
  function noteCortexHealth(h) {
    if (Number(h.id) > 0 && Number(h.id) <= journaledUpTo()) return; // já está no Diário
    const title = `${HEALTH_TITLE[h.skill] || 'Manutenção'}${h.skill === 'otimizar-unidade' && h.target ? ` ${String(h.target)}${/^[A-Z]$/.test(String(h.target)) ? ':' : ''}` : ''}`;
    const detail = h.status === 'cancelamento-pedido' ? 'cortada no meio pelo Cortex (você voltou, bateria ou PC ocupado); o Windows pode ter levado alguns minutos para encerrar'
      : h.cortada ? 'cortada no meio pelo Cortex (você voltou, bateria ou PC ocupado)' : `${h.ok ? 'concluída' : 'não concluída'} pelo Cortex com o PC parado${h.resumo ? ` · ${String(h.resumo).slice(0, 160)}` : ''}`;
    recordActivity(title, detail);
    Nexo.journal?.record?.({ actionId: h.skill === 'sfc' ? 'sfc-scan' : 'drive-optimize', title, risk: 'baixo', reversible: false, authorization: `o Cortex, no modo "${MODE_NAME[h.permission || h.modo] || 'Testar sozinho com o PC parado'}"`, detail });
    Nexo.emit?.('journal');
    if (Number(h.id) > 0) { try { localStorage.setItem(HEALTH_JOURNAL_KEY, String(Math.max(journaledUpTo(), Number(h.id)))); } catch { /* só nesta sessão */ } }
  }
  /** Ao abrir: as manutenções do Cortex que ainda não estão no Diário (a janela estava fechada quando aconteceram). */
  async function catchUpHealthJournal() {
    if (!has('cortexHealth')) return;
    let view = null;
    try { view = await bridge.cortexHealth(); } catch { view = null; }
    const mark = journaledUpTo();
    const items = (view?.items || []).filter((h) => h.origem === 'cortex' && Number(h.id) > mark).sort((a, b) => a.id - b.id);
    if (!mark && !items.length) return;
    for (const h of items) noteCortexHealth({ ...h, permission: h.permission || view?.permission });
  }
  catchUpHealthJournal();
  if (has('onCortexUpdate')) bridge.onCortexUpdate((payload) => {
    if (payload?.settings) { cx.settings = payload.settings; renderDot(); }
    if (payload?.lab) noteCortexLab(payload.lab);
    // Saúde: o que o Cortex fez sozinho (otimizar unidade, SFC) vai para o Diário de alterações e para a Atividade.
    if (payload?.saude && payload.saude.origem === 'cortex') noteCortexHealth(payload.saude);
    if (payload?.saude) Nexo.emit?.('cortex-saude', payload.saude);
    // A verificação do Cortex foi pausada no meio (bateria, calor, PC ocupado ou você voltou): fica na Atividade.
    if (payload?.pausa?.instrumento === 'analise') recordActivity('Verificação completa', String(payload.pausa.text || 'pausada pelo Cortex').slice(0, 200));
    // A análise profunda (do Cortex ou da pessoa) entrou na memória: a parte de análise relê o relatório.
    if (payload?.analise) {
      Nexo.emit?.('cortex-analise', payload.analise);
      if (payload.analise.origem === 'cortex') recordActivity('Verificação completa', `feita pelo Cortex com o PC parado · ${Number(payload.analise.achados) || 0} achados guardados na memória`);
    }
    if (Nexo.state.view === 'cortex' || payload?.inv || payload?.instrumento || payload?.propostas || payload?.descobertas) soon();
  });
})();
