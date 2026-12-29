/*
 * Consertos · o fone Bluetooth que perde o som estéreo (0.11.21, A8). Com o microfone dele aberto, o fone troca a música pelo
 * modo de chamada, com som de telefone. Se o PC tem outro microfone, basta ele virar o padrão. Só avisa e oferece: quem troca
 * é a pessoa, e o microfone de antes fica guardado para voltar.
 *
 * avaliar(lido) → { atual, preso, para }: `preso` quando o microfone padrão é o do fone em que o som está tocando; `para` é o
 *   microfone dedicado que ele pode usar no lugar. O Bluetooth LE Audio fica de fora: nele o estéreo continua com o microfone aberto.
 * doWindows(coletor --mics), doLinux(pw-dump) → lido: { microfones: [{ id, nome, fone, dedicado, aparelho }], padroes: [id], som }
 */
'use strict';

const FONE = /^BTH(HF)?ENUM$/i;
const DE_MENTIRA = /^(ROOT|SWD)$/i; // cabos virtuais e trocadores de voz
const MICROFONE_OU_HEADSET = [4, 5]; // a forma que o Windows dá ao aparelho; a mixagem estéreo tem outra

const textoCurto = (v) => String(v ?? '').slice(0, 120);

function doWindows(agora) {
  if (!agora) return null;
  const microfones = agora.microfones.map((m) => ({
    id: m.id, nome: textoCurto(m.nome), aparelho: m.aparelho, fone: FONE.test(m.barramento), dedicado: !/^BTH/i.test(m.barramento) && !DE_MENTIRA.test(m.barramento) && MICROFONE_OU_HEADSET.includes(m.forma)
  }));
  return { microfones, padroes: agora.padrao.filter(Boolean), som: agora.som && { aparelho: agora.som.aparelho, fone: FONE.test(agora.som.barramento) } };
}

/** O nome do nó (node.name) é fixo entre reinícios; o número dele muda a cada vez que o PipeWire abre. */
function doLinux(objetos) {
  if (!Array.isArray(objetos)) return null;
  const nos = objetos.map((o) => o?.info?.props || {}).filter((p) => p['node.name']);
  const daClasse = (classe) => nos.filter((p) => p['media.class'] === classe);
  const padrao = padraoDo(objetos);
  const aparelho = (p) => p['api.bluez5.address'] ?? p['device.id'] ?? null;
  const fone = (p) => p['device.api'] === 'bluez5' || /^bluez_/.test(p['node.name']);
  const som = daClasse('Audio/Sink').find((p) => p['node.name'] === padrao.sink);
  return {
    microfones: daClasse('Audio/Source').map((p) => ({ id: p['node.name'], nome: textoCurto(p['node.description'] || p['node.name']), aparelho: aparelho(p), fone: fone(p), dedicado: p['device.api'] === 'alsa' })),
    padroes: padrao.source ? [padrao.source] : [], som: som ? { aparelho: aparelho(som), fone: fone(som) } : null
  };
}

/** O que a pessoa escolheu (configured) e o que está valendo, pelo nome: { sink, source, escolhido: { sink, source } }. */
function padraoDo(objetos) {
  const valores = (objetos.find((o) => o?.props?.['metadata.name'] === 'default')?.metadata || []).filter((m) => m.subject === 0);
  const nome = (chave) => valores.find((m) => m.key === chave)?.value?.name ?? null;
  return { sink: nome('default.audio.sink'), source: nome('default.audio.source'), escolhido: { sink: nome('default.configured.audio.sink'), source: nome('default.configured.audio.source') } };
}

function avaliar(lido) {
  if (!lido) return { atual: null, preso: false, para: null };
  const achar = (id) => lido.microfones.find((m) => m.id === id);
  const padroes = lido.padroes.map(achar).filter(Boolean);
  const doFone = padroes.find((m) => m.fone && lido.som && (lido.som.fone || (m.aparelho && m.aparelho === lido.som.aparelho)));
  const atual = doFone || padroes[0] || null;
  return { atual, preso: Boolean(doFone), para: doFone ? lido.microfones.find((m) => m.dedicado) || null : null };
}

module.exports = { avaliar, doLinux, doWindows, padraoDo };
