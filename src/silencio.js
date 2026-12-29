/*
 * As horas de silêncio (v0.11.21, item 7): uma grade com as 168 horas da semana (domingo 0h = 0). Só as contas, iguais na
 * tela e no processo principal; quem troca o modo de energia é electron/perf/silencio.cjs.
 *
 *   A grade é um texto de 168 letras, "1" nas horas de silêncio.
 *   limpar(texto) → grade válida (vazia se não for uma)      ativo(grade, quando) → é hora de silêncio?
 *   proximaTroca(grade, quando) → o horário em que muda, ou null se ela nunca muda
 *   noite() → 22h às 7h, todo dia      sugerir(habito) → a noite sem as horas em que a pessoa costuma jogar
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoSilencio = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const FAIXAS = 168;
  const JOGANDO = 40; // média de uso da placa de vídeo, em %, a partir da qual aquela hora é de jogo (a mesma da Imunidade)
  const [DEITA, LEVANTA] = [22, 7];
  const VAZIA = '0'.repeat(FAIXAS);

  const limpar = (texto) => (typeof texto === 'string' && /^[01]{168}$/.test(texto) ? texto : VAZIA);
  const faixaDe = (quando) => { const d = new Date(quando); return d.getDay() * 24 + d.getHours(); };
  const ativo = (grade, quando) => grade[faixaDe(quando)] === '1';
  const horas = (grade) => grade.replaceAll('0', '').length;

  /** Anda pelo relógio do PC, hora a hora: no horário de verão o dia tem 23 ou 25 horas, e a conta continua certa. */
  function proximaTroca(grade, quando) {
    const agora = ativo(grade, quando);
    const d = new Date(quando);
    d.setMinutes(0, 0, 0);
    let em = d.getTime();
    for (let passo = 0; passo <= FAIXAS + 1; passo += 1) {
      em += 3600000;
      if (ativo(grade, em) !== agora) return em;
    }
    return null;
  }

  const desenhar = (vale) => Array.from({ length: FAIXAS }, (_, i) => (vale(i % 24, i) ? '1' : '0')).join('');
  const daNoite = (hora) => hora >= DEITA || hora < LEVANTA;
  const noite = () => desenhar(daNoite);
  const sugerir = (habito) => desenhar((hora, i) => daNoite(hora) && !(habito?.[i] >= JOGANDO));

  return { FAIXAS, VAZIA, limpar, ativo, faixaDe, horas, proximaTroca, noite, sugerir };
});
