/*
 * Quanta memória a placa de vídeo tem e quanta está livre agora, em bytes (v0.11.20, fatia 20.4). Usa o que o Nexo já sabe
 * ler: nvidia-smi, os arquivos do amdgpu no Linux e, no Windows com outra placa, os sensores.
 * null: não sei, ou é um vídeo integrado, que divide a memória com o PC (aí a conta da placa não vale).
 */
'use strict';

const MB = 1048576;
const DEDICADA_MIN = 2048 * MB;

const daNvidia = (p) => ({ total: p.memoryTotalMb, usada: p.memoryUsedMb });
const doLinux = (p) => (p ? [{ total: p.vramTotalMB, usada: p.vramDedMB }] : []);
function dosSensores(leitura) {
  return (leitura?.devices || []).filter((d) => /^Gpu/.test(d.type)).map((d) => {
    const de = (nome) => {
      const s = (d.sensors || []).find((x) => /^(?:Small)?Data$/.test(x.type) && nome.test(x.name) && !/shared/i.test(x.name));
      return s ? s.value * (s.type === 'Data' ? 1024 : 1) : null;
    };
    return { total: de(/memory total/i), usada: de(/memory used/i) };
  });
}

/** A maior placa da lista. lista: [{ total, usada }] em MB */
function maior(lista) {
  const [p] = lista.filter((x) => Number.isFinite(x.total)).sort((a, b) => b.total - a.total);
  if (!p || p.total * MB < DEDICADA_MIN) return null;
  return { total: p.total * MB, ...(Number.isFinite(p.usada) ? { livre: Math.max(0, p.total - p.usada) * MB } : {}) };
}

function criarMemoriaDaPlaca({ platform = process.platform, nvidia, linux, sensores }) {
  return async () => {
    const achada = maior((await nvidia().catch(() => [])).map(daNvidia));
    if (achada) return achada;
    return maior(platform === 'linux' ? doLinux(await linux().catch(() => null)) : dosSensores(await sensores().catch(() => null)));
  };
}

module.exports = { criarMemoriaDaPlaca };
