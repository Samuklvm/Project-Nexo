/* Jogos → datas, números e nomes no idioma da tela. O processo principal manda a loja e a origem da capa em português
 * (são também valores que ele compara); aqui viram texto traduzido só na hora de mostrar. */
(function () {
  const { t, fmtDate, fmtNumber } = window.NexoI18n;
  const LOJAS = { outro: 'library.lojaInstalado', manual: 'library.lojaManual', xboxconta: 'library.lojaContaXbox' };
  const CAPAS = {
    'sua imagem': 'library.capaSuaImagem',
    'capa oficial (cache da Steam)': 'library.capaCacheSteam',
    'arte oficial do jogo': 'library.capaArteOficial',
    'capa oficial (internet)': 'library.capaInternet',
    'capa oficial da Steam': 'library.capaSteam',
    'capa oficial da Microsoft Store': 'library.capaMicrosoftStore',
    'capa oficial do Xbox': 'library.capaXbox'
  };

  const when = (at) => fmtDate(at, { day: '2-digit', month: 'short', year: 'numeric' });
  function short(at) {
    const sameYear = new Date(at).getFullYear() === new Date().getFullYear();
    return fmtDate(at, sameYear ? { day: '2-digit', month: 'short' } : { day: '2-digit', month: '2-digit', year: '2-digit' });
  }
  function hours(minutes) {
    if (!Number.isFinite(minutes)) return null;
    if (minutes < 60) return t('library.minutos', { n: minutes });
    const digits = minutes < 600 ? 1 : 0;
    return t('library.horas', { n: fmtNumber(minutes / 60, { minimumFractionDigits: digits, maximumFractionDigits: digits }) });
  }
  const percent = (value) => fmtNumber(value / 100, { style: 'percent', maximumFractionDigits: 1 });
  const storeName = (game) => (Object.hasOwn(LOJAS, game.source) ? t(LOJAS[game.source]) : game.sourceLabel);
  function coverName(game) {
    if (!game.coverSource) return t('library.capaGerada');
    return Object.hasOwn(CAPAS, game.coverSource) ? t(CAPAS[game.coverSource]) : game.coverSource;
  }

  window.NexoLibraryText = { when, short, hours, percent, storeName, coverName };
})();
