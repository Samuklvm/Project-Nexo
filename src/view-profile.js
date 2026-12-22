/* Perfil de uso: Jogos, Trabalho e criação ou Uso geral. Escolha do usuário, trocável a qualquer momento. */
(function () {
  const saved = readJSON(Nexo.keys.profile, null);
  Nexo.profile = { id: NexoProfiles.isValid(saved) ? saved : null };
  Nexo.profileData = () => NexoProfiles.get(Nexo.profile.id || NexoProfiles.DEFAULT);

  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const rowsHtml = (name, selected) => NexoProfiles.list().map(({ id }) => `<label class="choice"><input type="radio" name="${name}" value="${id}"${id === selected ? ' checked' : ''} /><span><strong>${escapeHtml(NexoProfiles.nome(id))}</strong><small>${escapeHtml(`${NexoProfiles.resumo(id)} ${NexoProfiles.detalhe(id)}`)}</small></span></label>`).join('');
  const current = () => Nexo.profile.id || NexoProfiles.DEFAULT;

  function render() {
    const label = t('home.profile.chip', { name: NexoProfiles.nome(current()) });
    setText('hero-profile', label);
    setText('sess-profile-chip', label);
    setText('power-tip', NexoProfiles.dica(current()));
    const list = document.getElementById('profile-cards');
    if (list) list.innerHTML = rowsHtml('set-profile', current());
  }

  Nexo.setProfile = function setProfile(id) {
    if (!NexoProfiles.isValid(id)) return false;
    Nexo.profile.id = id;
    if (!writeJSON(Nexo.keys.profile, id)) showToast(t('home.profile.saveFail'));
    render();
    Nexo.emit('profile', id);
    Nexo.emit('learned'); // recalcula índice, observações e análise com os novos pesos
    return true;
  };

  /** Troca o perfil de uso numa janela (a primeira escolha é feita em src/boas-vindas.js). */
  Nexo.chooseProfile = async function chooseProfile() {
    const dialog = Nexo.dialog({
      title: t('home.profile.title'), wide: true,
      html: `<p class="muted">${t('home.profile.body')}</p><div class="choice-list" id="dialog-profiles" role="radiogroup">${rowsHtml('dialog-profile', current())}</div>`,
      actions: [{ id: 'later', label: t('app.cancel') }, { id: 'save', label: t('home.profile.use'), tone: 'primary' }]
    });
    let selected = current();
    document.getElementById('dialog-profiles').addEventListener('change', (event) => { selected = event.target.value; });
    if (await dialog.done === 'save') Nexo.setProfile(selected);
  };

  document.getElementById('profile-cards')?.addEventListener('change', (event) => { if (Nexo.setProfile(event.target.value)) showToast(t('home.profile.changed', { name: NexoProfiles.nome(event.target.value) })); });
  document.getElementById('hero-profile')?.addEventListener('click', () => Nexo.chooseProfile());
  document.getElementById('sess-profile-chip')?.addEventListener('click', () => Nexo.chooseProfile());
  document.addEventListener('nexo:language-changed', render);
  render();
})();
