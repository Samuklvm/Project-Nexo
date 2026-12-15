/*
 * Cortex · Forja (o que o Cortex propõe e descobre): propostas de ajuste, descobertas da internet que viram testes
 * (as futuras Receitas da Forja) e o plano do teste com reinício.
 * Parte de src/views/cortex/.
 */
(function () {
  const cx = window.__nexoCortexView;
  if (!cx) return;
  const { $id, bridge, corners, has } = cx;
  /* ---------- Propostas do Cortex (o plano do otimizador com a evidência dele) ---------- */
  const PROP_STATUS = { proposta: 'Proposta', provada: 'Provada neste PC', misto: 'Resultado misto', 'sem-ganho': 'Sem ganho neste PC', 'volta-falhou': 'A volta falhou', aplicada: 'Aplicada por você', desfeita: 'Desfeita', evitar: 'Piora o que você usa' };
  const quoted = (names) => names.map((n) => `“${n}”`).join(', ').replace(/, ([^,]*)$/, ' e $1');
  const PROP_CAT = { jogo: 'O seu jogo', rede: 'Ping e rede', energia: 'Energia e processador', inicio: 'Início com o sistema', windows: 'Sistema mais leve', sistema: 'Disco e memória', reinicio: 'Medir com reinício' };
  function renderProposals() {
    const host = $id('cx-proposals');
    if (!host) return;
    host.hidden = !has('cortexProposals');
    if (host.hidden) return;
    const list = Array.isArray(cx.proposals?.items) ? cx.proposals.items : [];
    const card = (p) => {
      const status = PROP_STATUS[p.status] ? p.status : 'proposta';
      const proved = Array.isArray(p.proved) ? p.proved.map(String) : [];
      const untested = Number(p.untested) > 0 ? ` ${Number(p.untested) === 1 ? 'Um ajuste do item' : `${Number(p.untested)} ajustes do item`} eu não testei; o plano mede cada um antes de manter.` : '';
      const note = status === 'volta-falhou' ? '<p class="cx-prop-warn">Não recomendo aplicar agora: um ajuste testado não voltou ao original. O Nexo tenta de novo na próxima abertura, e o aviso está no Diário de alterações.</p>'
        : status === 'sem-ganho' ? '<p>Não recomendo aplicar: no teste, não ganhou neste PC.</p>'
          : status === 'evitar' ? '<p>Não recomendo aplicar: ganhou no geral, mas piora algo que você disse que importa.</p>'
          : status === 'misto' ? '<p>Parte ganhou e parte piorou neste PC: o plano mede de novo e só mantém o que ganhar.</p>'
            : status === 'provada' ? `<p>${escapeHtml(`Recomendo aplicar: ${quoted(proved)} ${proved.length === 1 ? 'ganhou' : 'ganharam'} de verdade no teste.${untested} Aplicar é com você, pelo plano.`)}</p>`
              : p.willTest ? '<p>Antes de recomendar, eu testo os ajustes de risco baixo disto com o PC parado e volto tudo ao original.</p>' : '';
      const colateral = p.colateral ? `<p class="cx-prop-warn">${escapeHtml(p.colateral)} Responda na Conversa.</p>` : '';
      return `<article class="cx-prop" data-s="${escapeHtml(status)}">${corners()}<small>${escapeHtml(PROP_CAT[p.category] || 'Otimização')} · ${escapeHtml(PROP_STATUS[status])}</small>
        <strong>${escapeHtml(p.title || '')}</strong>${note}${colateral}
        ${(p.evidence || []).length ? `<ul>${p.evidence.slice(0, 5).map((e) => `<li>${escapeHtml(e)}</li>`).join('')}</ul>` : ''}
        <div class="cx-actions"><button type="button" class="cx-btn ghost" data-prop-open="${escapeHtml(p.id)}">Ver no plano</button></div></article>`;
    };
    host.innerHTML = `<header class="cx-head"><h3 id="cx-proposals-t">Propostas do Cortex</h3></header>
      <p class="cx-flavor">Os itens do seu plano de otimização, com o que o Cortex já sabe deste PC sobre cada um. Aplicar de vez é sempre escolha sua, pelo plano, com volta no Diário de alterações.</p>
      ${list.length ? `<div class="cx-props">${list.slice(0, 12).map(card).join('')}</div>` : '<p class="cx-empty">Ainda não há plano. Depois da verificação completa, use “Otimizar este PC”: cada item do plano aparece aqui como proposta, com a evidência que o Cortex tiver.</p>'}`;
  }
  /* ---------- Descobertas da IA na internet (0.11.14): o que ela achou e o que o Cortex fez com cada ideia ---------- */
  const DISC_STATUS = { 'na-fila': 'Na fila do laboratório', testado: 'Testado neste PC', 'acima-do-risco': 'Precisa do modo extremo', observando: 'Esperando você liberar os testes', ideia: 'Ideia guardada para a Forja' };
  const DISC_VERDICT = { melhorou: 'ganhou', piorou: 'piorou', 'sem-diferenca': 'não mudou além do ruído', misto: 'deu resultado misto' };
  const fonteId = (link) => (/^https:\/\/superuser\.com\/q\/(\d{1,12})$/.exec(String(link || '')) || [])[1] || null;
  function renderDiscoveries() {
    const host = $id('cx-discoveries');
    if (!host) return;
    host.hidden = !has('cortexDiscoveries');
    if (host.hidden) return;
    const d = cx.discoveries || {};
    const list = Array.isArray(d.items) ? d.items : [];
    const card = (i) => {
      const status = DISC_STATUS[i.status] ? i.status : 'ideia';
      const pctTxt = Number.isFinite(i.delta) ? ` (${i.delta > 0 ? '+' : ''}${(Math.round(i.delta * 10) / 10).toFixed(1).replace('.', ',')}%)` : '';
      const note = status === 'testado' ? `No teste, “${i.label}” ${DISC_VERDICT[i.verdict] || 'foi medido'}${pctTxt} e voltou ao original.`
        : status === 'na-fila' ? `O laboratório sabe provar isso (“${i.label}”, risco ${i.risco}): testo com o PC parado, meço antes e depois e volto ao original.`
          : status === 'acima-do-risco' ? `“${i.label}” tem risco ${i.risco}: só testo com o modo extremo ligado e o ponto de restauração.`
            : status === 'observando' ? `Corresponde a “${i.label}”, mas agora o Cortex só observa.`
              : 'O laboratório ainda não sabe testar isso. Fica guardado para a Forja, que vai montar testes novos.';
      const id = fonteId(i.fonte);
      return `<article class="cx-prop cx-disc" data-s="${escapeHtml(status)}">${corners()}<small>${escapeHtml(DISC_STATUS[status])}</small>
        <strong>${escapeHtml(i.titulo || '')}</strong>${i.porque ? `<p>${escapeHtml(i.porque)}</p>` : ''}
        <p class="cx-disc-note">${escapeHtml(note)}</p>${!i.ajuste && i.como ? `<p class="cx-disc-how">${escapeHtml(i.como)}</p>` : ''}
        ${id ? `<div class="cx-actions"><button type="button" class="cx-btn ghost" data-disc-fonte="${id}">Ver a fonte (Super User)</button></div>` : ''}</article>`;
    };
    const when = d.at ? new Date(d.at).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }).replace(/\.$/, '') : null;
    const empty = d.ativo
      ? 'Com o PC parado, a IA procura na internet (uma vez por dia) ajustes para o seu sistema e processador. As ideias aparecem aqui.'
      : 'Conecte uma IA na nuvem (OpenRouter ou Groq, na página Conexões) e o Cortex passa a procurar na internet ajustes para este PC.';
    host.innerHTML = `<header class="cx-head"><h3 id="cx-discoveries-t">Descobertas da IA na internet</h3></header>
      <p class="cx-flavor">A IA lê o que a internet diz sobre o seu sistema e processador. Nada daqui roda direto: o que o Laboratório já sabe testar entra na fila e é medido; o resto fica guardado como ideia.${when ? ` Última busca: ${escapeHtml(when)}.` : ''}</p>
      ${list.length ? `<div class="cx-props">${list.slice(0, 12).map(card).join('')}</div>` : `<p class="cx-empty">${escapeHtml(empty)}</p>`}`;
  }
  /*
   * Teste com reinício preparado pelo Cortex (modo extremo, Windows): serviços, rede ou placa de vídeo, com a guarda
   * pré-voo conferida. Só começa com a pessoa: o botão monta o teste na tela do teste com reinício, que pede a confirmação.
   */
  const GUARD_TEXT = { ativo: 'ativo', desligado: 'desligado', suspenso: 'suspenso', desconhecido: 'não deu para ler' };
  function renderRebootPlan() {
    const host = $id('cx-reboot');
    if (!host) return;
    const r = cx.rebootPlan || {};
    host.hidden = !has('cortexRebootPlan') || !r.ativo;
    if (host.hidden) return;
    const plan = r.plan;
    const guard = r.guard;
    const head = `<header class="cx-head"><h3 id="cx-reboot-t">Teste com reinício (com você presente)</h3></header>
      <p class="cx-flavor">Serviços, rede e placa de vídeo só valem depois de reiniciar. O Cortex escolhe o que testar e confere o boot; o teste só começa quando você mandar, porque o PC reinicia algumas vezes.</p>`;
    if (r.rodando) { host.innerHTML = `${head}<p class="cx-empty">Há um teste com reinício em andamento. Ele continua sozinho depois de cada reinício.</p>`; return; }
    if (!plan) { host.innerHTML = `${head}<p class="cx-empty">Nada novo para testar com reinício agora: o que cabe no risco liberado já foi testado ou não existe neste PC.</p>`; return; }
    const lines = plan.changes.map((c) => `<li>${escapeHtml(c.label)}: ${escapeHtml(c.beforeLabel || 'atual')} → ${escapeHtml(c.afterLabel || '')}</li>`).join('');
    const guardLine = guard ? `BitLocker: ${escapeHtml(GUARD_TEXT[guard.bitlocker] || guard.bitlocker)} · Secure Boot: ${escapeHtml(GUARD_TEXT[guard.secureBoot] || guard.secureBoot)} · Boot (BCD): o Nexo nunca mexe. ${escapeHtml(guard.motivo || '')}` : '';
    host.innerHTML = `${head}<article class="cx-prop cx-disc cx-reboot-card" data-s="${guard && !guard.ok ? 'acima-do-risco' : 'na-fila'}">${corners()}<small>${escapeHtml(plan.label)}</small>
      <strong>${plan.changes.length === 1 ? '1 ajuste' : `${plan.changes.length} ajustes`} pronto${plan.changes.length === 1 ? '' : 's'} para testar</strong><ul class="cx-reboot-list">${lines}</ul>
      ${guardLine ? `<p class="cx-disc-note">${guardLine}</p>` : ''}
      ${guard && !guard.ok ? '' : '<div class="cx-actions"><button type="button" class="cx-btn" data-reboot-compose>Montar o teste</button></div>'}</article>`;
  }
  $id('cx-reboot')?.addEventListener('click', (event) => {
    if (!event.target.closest('[data-reboot-compose]')) return;
    const plan = cx.rebootPlan?.plan;
    if (!plan || typeof Nexo.composeRebootTest !== 'function') { showToast('O teste com reinício funciona no aplicativo para Windows.'); return; }
    Nexo.go?.('lab');
    Nexo.composeRebootTest(plan.changes.map((c) => ({ item: { id: c.id, label: c.label, values: c.before, current: c.beforeLabel, reboot: c.reboot, admin: c.admin }, option: { values: c.after, label: c.afterLabel } })));
  });
  $id('cx-discoveries')?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-disc-fonte]');
    if (!button || !has('cortexOpenFonte')) return;
    bridge.cortexOpenFonte(button.dataset.discFonte).catch(() => showToast('Não consegui abrir a fonte agora.'));
  });
  $id('cx-proposals')?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-prop-open]');
    if (!button) return;
    if (Nexo.openOptimizer) Nexo.openOptimizer({ focus: button.dataset.propOpen });
    else showToast('O plano de otimização funciona no aplicativo para Windows.');
  });

  $id('cx-tool-ask')?.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-tool]');
    if (!button || button.disabled || !has('cortexToolAnswer')) return;
    const yes = button.dataset.tool === 'yes';
    setButtonBusy(button, true, yes ? 'Combinado…' : 'Tudo bem…');
    let runNow = null;
    try {
      const result = await bridge.cortexToolAnswer(Number(button.dataset.id), yes);
      runNow = result?.ok ? result?.runNow || null : null;
      if (!runNow) showToast(result?.ok ? (yes ? 'Combinado: o Cortex faz isso quando o PC estiver parado e sem jogo.' : 'Tudo bem: o Cortex não pede isso de novo por uma semana.') : result?.reason || 'Esse pedido já não está mais aberto.');
    } catch (error) { showToast(error.message || 'Não consegui responder ao pedido agora.'); }
    await cx.refresh();
    // Manutenção com administrador: roda agora, pela sala Saúde, com a pessoa na frente (o pedido já foi a confirmação).
    if (runNow) {
      if (runNow.skill === 'sfc') await Nexo.health?.runSfc?.({ skipConfirm: true });
      else await Nexo.health?.optimizeDrive?.(runNow.target, { skipConfirm: true });
      await cx.refresh();
    }
  });
  Object.assign(cx, { renderDiscoveries, renderProposals, renderRebootPlan });
})();
