/*
 * Primeira abertura numa janela só, com no máximo dois passos:
 *   1. como a pessoa usa o PC (perfil);
 *   2. até onde o Cortex pode ir sozinho, o aviso do Linux e a ajuda anônima (desligada até a pessoa marcar).
 * Só aparece o que ainda não foi respondido, então quem já usa o Nexo não responde de novo. Nada é gravado antes de
 * "Concluir"; fechar com o X deixa tudo como está e a janela volta na próxima abertura.
 * Espera sem limite: o app pode abrir escondido na bandeja, e outra janela pode estar na frente.
 */
(function () {
  const bridge = desktopBridge;
  const Page = window.NexoCortexPage;
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const LINUX_KEY = 'nexo-linux-notice';
  const lsGet = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
  const lsSet = (key, value) => { try { localStorage.setItem(key, value); } catch { /* só nesta sessão */ } };
  const modalRoot = document.getElementById('modal-root');
  const modalOpen = () => Boolean(modalRoot?.childElementCount);
  let showing = false;
  let done = false; // já apareceu nesta abertura: só volta na próxima
  let checking = false;

  const readCortex = async () => { try { return await bridge.cortexSettings(); } catch { return null; } };
  const readCloud = async () => { try { return await bridge.cloudStatus(); } catch { return null; } };

  /** O que falta responder. Uma leitura que falhou não vira pergunta. */
  async function pending() {
    const cortex = bridge?.cortexSettings && bridge?.cortexSetSettings ? await readCortex() : null;
    const cloud = bridge?.cloudStatus && bridge?.cloudSet ? await readCloud() : null;
    return {
      profile: !Nexo.profile?.id,
      cortex: Page?.firstRun(cortex).show ? cortex : null,
      telemetry: Boolean(cloud?.configured && !cloud.asked),
      linux: Boolean(bridge) && Nexo.platform === 'linux' && lsGet(LINUX_KEY) !== '1'
    };
  }
  const anything = (need) => Boolean(need.profile || need.cortex || need.telemetry || need.linux);

  const MODES = [
    ['observar', () => t('home.welcome.watch'), () => t('home.welcome.watchHelp')],
    ['pedir', () => t('home.welcome.ask'), () => t('home.welcome.askHelp')],
    ['sozinho', () => t('home.welcome.alone'), () => t('home.welcome.aloneHelp')]
  ];
  /** Lista de escolha única: uma linha por opção, com o texto que explica a diferença. */
  const row = (name, id, title, help, on, extra = '') => `<label class="choice"><input type="radio" name="${name}" value="${id}"${on ? ' checked' : ''} /><span><strong>${escapeHtml(title)}${extra}</strong><small>${escapeHtml(help)}</small></span></label>`;

  function profileStep(answers) {
    const rows = NexoProfiles.list().map((profile) => row('wz-profile', profile.id, NexoProfiles.nome(profile.id), NexoProfiles.resumo(profile.id), answers.profile === profile.id)).join('');
    return { title: t('home.welcome.profileTitle'), html: `<p class="muted">${t('home.welcome.profileBody')}</p><div class="choice-list" role="radiogroup">${rows}</div>` };
  }
  function cortexStep(answers, need) {
    const parts = [];
    if (need.cortex) {
      const pill = `<i class="pill">${t('home.welcome.recommended')}</i>`;
      parts.push(`<p class="muted">${t('home.welcome.cortexBody')}</p>
        <div class="choice-list" role="radiogroup">${MODES.map(([id, title, help]) => row('wz-cortex', id, title(), help(), answers.cortex === id, need.cortex.recommended === id ? pill : '')).join('')}</div>`);
    }
    if (need.telemetry) parts.push(`<label class="switch"><input type="checkbox" id="wz-telemetry"${answers.telemetry ? ' checked' : ''} /><i></i><span><strong>${t('home.welcome.share')}</strong><small>${t('home.welcome.shareHelp')}</small></span></label>`);
    const notes = [t('home.welcome.errors')];
    if (need.linux) notes.push(t('home.welcome.linux'));
    parts.push(`<ul class="muted wz-notes">${notes.map((note) => `<li>${escapeHtml(note)}</li>`).join('')}</ul>`);
    return { title: need.cortex ? t('home.welcome.cortexTitle') : t('home.welcome.lastTitle'), html: parts.join('') };
  }

  /** Grava as respostas. Falha ao gravar não some: avisa, e a pergunta volta na próxima abertura. */
  async function save(answers, need) {
    if (need.profile) Nexo.setProfile(answers.profile);
    if (need.linux) lsSet(LINUX_KEY, '1');
    try {
      if (need.cortex) {
        const result = await bridge.cortexSetSettings({ permission: answers.cortex });
        if (!result?.ok) throw new Error(result?.reason || t('home.welcome.fail'));
        Nexo.emit('cortex-settings', result.settings);
      }
      if (need.telemetry) await Nexo.setCloudChoice?.({ telemetry: answers.telemetry });
      showToast(t('home.welcome.done'));
    } catch (error) { showToast(error.message || t('home.welcome.fail')); }
  }

  function show(need) {
    showing = true;
    const answers = { profile: NexoProfiles.DEFAULT, cortex: need.cortex?.recommended || 'observar', telemetry: false };
    const steps = [need.profile && profileStep, (need.cortex || need.telemetry || need.linux) && cortexStep].filter(Boolean);
    let index = 0;
    const dialog = Nexo.dialog({ title: '', wide: true, className: 'boas-vindas', dismissible: false });
    const paint = () => {
      const { title, html } = steps[index](answers, need);
      dialog.setTitle(title);
      dialog.setBody(html);
      const last = index === steps.length - 1;
      const next = last ? { id: 'ok', label: t('home.welcome.finish'), tone: 'primary' } : { id: 'next', label: t('app.continue'), tone: 'primary', keepOpen: true, onClick: () => { index += 1; paint(); } };
      const back = index ? { id: 'back', label: t('app.back'), keepOpen: true, onClick: () => { index -= 1; paint(); } } : { id: 'later', label: t('app.later') };
      dialog.setActions([back, next]);
    };
    modalRoot.querySelector('.boas-vindas')?.addEventListener('change', (event) => {
      if (event.target.name === 'wz-profile') answers.profile = event.target.value;
      if (event.target.name === 'wz-cortex') answers.cortex = event.target.value;
      if (event.target.id === 'wz-telemetry') answers.telemetry = event.target.checked;
    });
    paint();
    dialog.done.then((answer) => {
      showing = false;
      done = true;
      return answer === 'ok' ? save(answers, need) : null;
    }).catch((error) => console.error('[boas-vindas]', error));
  }

  async function firstRun() {
    if (showing || done || checking || document.hidden || modalOpen()) return;
    checking = true; // a verificação inteira conta: duas chamadas nunca abrem duas janelas
    try {
      const need = await pending();
      if (document.hidden || modalOpen() || showing || done) return; // outra janela pode ter aberto durante a leitura
      if (anything(need)) show(need); else done = true;
    } finally { checking = false; }
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(firstRun, 1200); });
  if (modalRoot) new MutationObserver(() => { if (!modalOpen()) setTimeout(firstRun, 900); }).observe(modalRoot, { childList: true });
  setTimeout(firstRun, 1400);
})();
