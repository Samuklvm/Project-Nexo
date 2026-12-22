/*
 * Ferramenta da IA para a Detecção 2.0 (fatia 17.6): o Jarvis lê o retrato do PC agora (jogo aberto e por quê,
 * anti-cheats, GPU híbrida e em qual GPU o jogo roda, telas e Hz, tomada/bateria, chamada/gravação/build em curso,
 * BIOS e chipset). Só leitura: nada aqui muda o PC. A correção do Vanguard fica no botão da tela Jogos (pede UAC).
 * deps: { detector: { contexto({ gpu3d }), vanguard() } }
 */
'use strict';

const { t, fmtList } = require('../../src/i18n.js');

function resumir(d) {
  const partes = [];
  if (d.jogos?.length) partes.push(t('system.ia.pc.ctx.jogo', { nome: d.jogos[0].titulo || d.jogos[0].nome }));
  const ativos = (d.antiCheats || []).filter((a) => a.ativo).map((a) => a.nome);
  if (ativos.length) partes.push(t('system.ia.pc.ctx.antiCheat', { nomes: fmtList(ativos) }));
  if (d.hibrido) partes.push(t('system.ia.pc.ctx.hibrida'));
  if (d.apps?.resumo) partes.push(d.apps.resumo);
  if (d.energia?.bateria) partes.push(t(d.energia.tomada === false ? 'system.ia.pc.ctx.bateria' : 'system.ia.pc.ctx.tomada'));
  return partes.length ? partes.join(' · ') : t('system.ia.pc.ctx.nada');
}

function createDeteccaoTools({ detector } = {}) {
  return [
    {
      name: 'pc_contexto', classe: 'leitura',
      description: 'Retrato do PC agora: jogo aberto (com os sinais que confirmam), anti-cheats, GPU integrada/dedicada e em qual o jogo roda, telas (Hz, VRR), tomada ou bateria, chamada/gravação/compilação em curso, BIOS e chipset.',
      params: { properties: { gpu: { type: 'boolean', description: 'Medir o uso de GPU por processo (leva ~1 s a mais).' } } },
      async run({ gpu } = {}) {
        if (!detector || typeof detector.contexto !== 'function') return { ok: false, resumo: t('system.ia.app.semPeca.deteccao') };
        const d = await detector.contexto({ gpu3d: gpu === true });
        const vg = typeof detector.vanguard === 'function' ? await detector.vanguard().catch(() => null) : null;
        const dados = {
          jogos: (d.jogos || []).map((j) => ({ nome: j.titulo || j.nome, pontos: j.pontos, sinais: j.motivos, gpu: j.gpu?.tipo ?? null, alertaGpu: j.gpu?.alerta === true })),
          antiCheats: (d.antiCheats || []).map((a) => ({ nome: a.nome, ativo: a.ativo, kernel: a.kernel })),
          vanguard: vg?.presente ? { devOverride: vg.devOverride, precisaCorrigir: vg.risco } : null,
          gpus: (d.gpus || []).map((g) => ({ nome: g.nome, tipo: g.tipo, vramMb: g.vramMb })), hibrido: d.hibrido,
          telas: d.monitores?.telas || [], alertasTela: d.monitores?.alertas || [], energia: d.energia,
          ocupado: d.apps?.ocupado === true, apps: { chamada: d.apps?.chamada || [], gravacao: d.apps?.gravacao || [], compilacao: d.apps?.compilacao || [] },
          bios: d.hardware?.bios || null, chipset: d.hardware?.chipset || null
        };
        return { ok: true, resumo: resumir(d).slice(0, 240), dados };
      }
    }
  ];
}

module.exports = { createDeteccaoTools, resumir };
