/*
 * Monitores e VRR (v0.11.17, item 45): Hz reais, VRR (G-Sync/FreeSync/Adaptive-Sync), HDR e as otimizações de jogos
 * em janela do Windows. Regra de honestidade: o que o sistema não diz fica null ("não sei"), nunca um palpite.
 *  - Windows: Hz pelo Win32_VideoController; VRR e Auto HDR pela chave DirectXUserGlobalSettings (a mesma da tela
 *    "Gráficos" do Windows). G-Sync/FreeSync do painel do driver não aparecem ali: ficam null.
 *  - Linux: `xrandr --props` (modo atual com *, taxa, propriedade vrr_capable e "max bpc"/HDR quando o driver expõe).
 */

/** "SwapEffectUpgradeEnable=1;VRROptimizeEnable=0;AutoHDREnable=1;" -> { vrrOtimizado, janelaOtimizada, autoHdr }. */
function lerGlobalDx(texto) {
  const valores = {};
  for (const par of String(texto || '').split(';')) {
    const [chave, valor] = par.split('=');
    if (chave && valor !== undefined) valores[chave.trim()] = valor.trim();
  }
  const bool = (chave) => (chave in valores ? valores[chave] === '1' : null);
  return { vrrOtimizado: bool('VRROptimizeEnable'), janelaOtimizada: bool('SwapEffectUpgradeEnable'), autoHdr: bool('AutoHDREnable') };
}

/** Saída do `xrandr --props` -> [{ saida, conectado, principal, largura, altura, hz, hzMax, vrrCapaz, vrrLigado }] */
function lerXrandr(texto) {
  const out = [];
  let atual = null;
  for (const linha of String(texto || '').split(/\r?\n/)) {
    const cabecalho = /^(\S+) (connected|disconnected)( primary)?(?: (\d+)x(\d+)\+\d+\+\d+)?/.exec(linha);
    if (cabecalho) {
      atual = { saida: cabecalho[1], conectado: cabecalho[2] === 'connected', principal: Boolean(cabecalho[3]), largura: Number(cabecalho[4]) || null, altura: Number(cabecalho[5]) || null, hz: null, hzMax: null, vrrCapaz: null, vrrLigado: null };
      out.push(atual);
      continue;
    }
    if (!atual) continue;
    const prop = /^\s+(vrr_capable|VRR_ENABLED|freesync|adaptive sync):\s*(\d)/i.exec(linha);
    if (prop) {
      if (/capable|freesync|adaptive/i.test(prop[1])) atual.vrrCapaz = prop[2] === '1';
      else atual.vrrLigado = prop[2] === '1';
      continue;
    }
    const modo = /^\s+\d+x\d+i?\s+(\S.*)$/.exec(linha);
    if (!modo) continue;
    const taxas = modo[1].trim().split(/\s+/).filter((taxa) => Number.isFinite(Number.parseFloat(taxa)));
    const emUso = taxas.find((taxa) => taxa.includes('*'));
    if (!emUso) continue; // outra resolução: a taxa dela não vale para esta
    atual.hz = Number.parseFloat(emUso);
    atual.hzMax = Math.max(...taxas.map((taxa) => Number.parseFloat(taxa)));
  }
  return out.filter((m) => m.conectado);
}

/**
 * Junta tudo num resumo por tela: { telas: [{ nome, hz, hzMax, vrr, hdr }], vrrOtimizado, autoHdr, alertas: [] }
 * Alertas (códigos, a interface traduz): 'hz-abaixo-do-maximo' (tela a 60 Hz podendo 144), 'vrr-desligado'.
 */
function resumir({ gpus = [], xrandr = null, globalDx = null } = {}) {
  const telas = [];
  if (xrandr) for (const m of xrandr) telas.push({ nome: m.saida, hz: m.hz, hzMax: m.hzMax, vrr: m.vrrLigado ?? m.vrrCapaz, hdr: null });
  else for (const g of gpus) if (g.ativa && g.hz) telas.push({ nome: g.nome, hz: g.hz, hzMax: null, vrr: null, hdr: null });
  const dx = globalDx ? lerGlobalDx(globalDx) : { vrrOtimizado: null, janelaOtimizada: null, autoHdr: null };
  const alertas = [];
  for (const t of telas) if (t.hz && t.hzMax && t.hzMax - t.hz >= 15) alertas.push({ codigo: 'hz-abaixo-do-maximo', tela: t.nome, hz: Math.round(t.hz), hzMax: Math.round(t.hzMax) });
  if (xrandr && xrandr.some((m) => m.vrrCapaz === true && m.vrrLigado === false)) alertas.push({ codigo: 'vrr-desligado' });
  return { telas, vrrOtimizado: dx.vrrOtimizado, janelaOtimizada: dx.janelaOtimizada, autoHdr: dx.autoHdr, alertas };
}

module.exports = { lerGlobalDx, lerXrandr, resumir };
