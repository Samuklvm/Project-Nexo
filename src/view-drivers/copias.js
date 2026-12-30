/*
 * As chaves da instalação e as cópias dos drivers, no painel "Seu PC": parte de src/view-drivers.js (v0.11.21).
 */
(window.NexoPartes = window.NexoPartes || {})['view-drivers/copias'] = function instalar(ctx) {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const tp = (key, count, vars) => window.NexoI18n?.tp(key, count, vars) ?? key;
  const { bridge, ico, timeText } = ctx;
  const { fmtBytes, fmtDate } = window.NexoI18n;

  function restoreLine() {
    if (!ctx.restoreOn) return t('drivers.instalaDiretoSemPonto');
    const at = Date.parse(ctx.restoreAt || '');
    if (!Number.isFinite(at)) return t('drivers.nenhumPontoCriadoPelo');
    if (new Date(at).toDateString() === new Date().toDateString()) return t('drivers.ultimoPontoHoje', { at: timeText(at) });
    return t('drivers.ultimoPonto', { day: fmtDate(at, { day: '2-digit', month: '2-digit' }), at: timeText(at) });
  }
  const chave = ({ id, icone, ligada, titulo, texto, linha = '' }) => `<label class="switch compact drivers-restore${ligada ? ' on' : ''}"><span class="dr-shield">${ico(icone)}</span><span class="dr-text"><strong>${escapeHtml(titulo)}</strong><small${linha}>${escapeHtml(texto)}</small></span><input id="${id}" type="checkbox"${ligada ? ' checked' : ''} /><i></i></label>`;
  const chaves = () => `<div class="drivers-switches">${chave({ id: 'drivers-restore', icone: 'i-shield', ligada: ctx.restoreOn, titulo: t('drivers.pontoRestauracaoAntesInstalar'), texto: restoreLine(), linha: ' id="drivers-restore-line"' })}${chave({ id: 'drivers-silent', icone: 'i-bolt', ligada: ctx.silentOn, titulo: t('drivers.instalarSemJanelas2'), texto: ctx.silentOn ? t('drivers.aceitaLicencaFabricanteRecusa') : t('drivers.cadaInstaladorAbreJanela') })}</div>`;

  const quando = (b) => fmtDate(b.at, { dateStyle: 'short', timeStyle: 'short' });
  const quantos = (b) => (Number.isInteger(b.count) ? tp('drivers.nDrivers', b.count) : '');
  const abrirBackup = (b) => `<button class="btn sm ghost" type="button" data-driver-backup-open="${escapeHtml(b.name)}">${escapeHtml(t('recursos.abrir'))}</button>`;
  const voltarBackup = (b, off) => `<button class="btn sm ghost" type="button" data-driver-backup-restore="${escapeHtml(b.name)}"${off}>${escapeHtml(t('recursos.restaurar'))}</button>`;
  const caixa = (icone, titulo, texto, botoes) => `<div class="dt-backup"><span class="dt-backup-ico">${ico(icone)}</span><div class="dt-backup-text"><strong>${escapeHtml(titulo)}</strong><small>${escapeHtml(texto)}</small></div><div class="dt-backup-actions">${botoes}</div></div>`;
  /** As cópias feitas pela pessoa e os drivers que o Nexo guardou antes de cada troca. */
  function copias() {
    const off = ctx.backupBusy || ctx.bulk ? ' disabled' : '';
    const todos = ctx.backups || [];
    const [ultimo] = todos;
    const feito = ultimo ? [t('drivers.ultimoBackupEm', { quando: quando(ultimo) }), quantos(ultimo)].filter(Boolean).join(' · ') : t('drivers.nenhumBackupAinda');
    const linha = { backup: t('drivers.fazendoBackupWindowsCopia'), restore: t('drivers.restaurando') }[ctx.backupBusy] || feito;
    const backup = caixa('i-box', t('drivers.backupDrivers'), linha, `<button class="btn sm" type="button" data-driver-backup${off}>${escapeHtml(t('drivers.fazerBackup'))}</button>${ultimo ? `${abrirBackup(ultimo)}${voltarBackup(ultimo, off)}` : ''}`);
    const lista = todos.length > 1 ? `<details class="dt-list"><summary>${escapeHtml(t('drivers.todosBackups'))} <span class="dt-count">${todos.length}</span></summary><ul>${todos.map((b) => `<li><span class="dt-list-when">${escapeHtml(quando(b))}</span><span class="dt-list-count">${escapeHtml(quantos(b))}</span>${abrirBackup(b)}${voltarBackup(b, off)}</li>`).join('')}</ul></details>` : '';
    const antigos = ctx.model?.anteriores || [];
    const espaco = antigos.reduce((soma, g) => soma + (g.bytes || 0), 0);
    const guardados = antigos.length ? caixa('i-clock', t('drivers.driversAnteriores'), [tp('drivers.nGuardados', antigos.length), fmtBytes(espaco)].join(' · '), `<button class="btn sm ghost" type="button" data-driver-esquecer${off}>${escapeHtml(t('drivers.apagarAnteriores'))}</button>`) : '';
    return `<div class="drivers-tools">${backup}${lista}${guardados}</div>`;
  }
  async function loadBackups() {
    try { ctx.backups = await bridge.driverBackups(); } catch { ctx.backups = []; }
    ctx.renderInspetor();
  }
  Object.assign(ctx, { chaves, copias, loadBackups, restoreLine });
};
