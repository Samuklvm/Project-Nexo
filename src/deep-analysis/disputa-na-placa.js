/*
 * Quem disputa a placa de vídeo, motor por motor (v0.11.21, item 10). A placa tem partes que trabalham sozinhas: a que desenha (3D),
 * a que comprime vídeo e a que copia dados. "Placa a 40%" pode esconder uma delas no limite. As leituras vêm da observação
 * (tick.motores, no Windows). Parte de src/deep-analysis.js.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['deep-analysis/disputa-na-placa'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const { t, fmtNumber, fmtPercent } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  const { F } = ctx;
  const TIPOS = [['desenho', /^3D$/i], ['video', /^Video ?(Encode|Codec)/i], ['copia', /^Copy/i]];
  const LIMITE = { desenho: 90, video: 90, copia: 80 };
  const PARTE_MIN = 10; // abaixo disso, tirar o programa da frente não muda nada que se perceba

  /**
   * O motor mais ocupado de cada tipo, na média de todas as leituras, e quem usa.
   * @param {object[]} leituras com `motores: [{ id, tipo, uso, donos: [{ pid, uso }] }]`
   * @param {(pid: number) => { label: string, role: string }} quem
   */
  function disputaNaPlaca(leituras, quem) {
    const motores = new Map();
    for (const { motores: lidos = [] } of leituras) for (const m of lidos) {
      const tipo = TIPOS.find(([, padrao]) => padrao.test(m.tipo))?.[0];
      if (!tipo) continue;
      const motor = motores.get(m.id) || { tipo, uso: 0, donos: new Map() };
      motor.uso += m.uso;
      for (const { pid, uso } of m.donos) {
        const { label, role } = quem(pid);
        const dono = motor.donos.get(label) || { label, role, uso: 0 };
        dono.uso += uso;
        motor.donos.set(label, dono);
      }
      motores.set(m.id, motor);
    }
    const media = (soma) => Math.round(soma / leituras.length);
    const saida = {};
    for (const motor of motores.values()) {
      const uso = Math.min(100, media(motor.uso));
      if (uso <= (saida[motor.tipo]?.uso ?? 0)) continue;
      saida[motor.tipo] = { uso, donos: [...motor.donos.values()].map((d) => ({ ...d, uso: media(d.uso) })).filter((d) => d.uso >= PARTE_MIN).sort((a, b) => b.uso - a.uso).slice(0, 4) };
    }
    return saida;
  }

  const listar = (donos) => donos.map((d) => `${d.label}: ${fmtPercent(d.uso / 100)}`);
  const cheio = (disputa, tipo) => (disputa?.[tipo]?.uso >= LIMITE[tipo] ? disputa[tipo] : null);

  function disputaFindings(observation, add) {
    const disputa = observation?.disputa;
    const desenho = cheio(disputa, 'desenho');
    const jogo = desenho?.donos.find((d) => d.role === 'game');
    const outros = desenho?.donos.filter((d) => d.role !== 'game' && d.role !== 'self') || [];
    if (jogo && outros.length) add(F('placa-disputa', 'video', 'media', t('cortex.da.placa.disputa', { programa: outros[0].label }), t('cortex.da.placa.disputaDetalhe', { jogo: jogo.label }), { evidence: listar(desenho.donos), confidence: 'media', action: { how: t('cortex.da.placa.disputaComo') } }));
    const video = cheio(disputa, 'video');
    if (video) add(F('placa-video-cheio', 'video', 'media', t('cortex.da.placa.video', { uso: fmtNumber(video.uso) }), t('cortex.da.placa.videoDetalhe'), { evidence: listar(video.donos), confidence: 'media', action: { how: t('cortex.da.placa.videoComo') } }));
    const copia = cheio(disputa, 'copia');
    if (copia) add(F('placa-copia-cheia', 'video', 'baixa', t('cortex.da.placa.copia', { uso: fmtNumber(copia.uso) }), t('cortex.da.placa.copiaDetalhe'), { evidence: listar(copia.donos), confidence: 'baixa', action: { how: t('cortex.da.placa.copiaComo') } }));
  }

  Object.assign(ctx, { disputaNaPlaca, disputaFindings });
});
