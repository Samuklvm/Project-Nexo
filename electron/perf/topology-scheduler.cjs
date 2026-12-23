/*
 * Em quais núcleos o jogo roda melhor (v0.11.20, item 62), pela topologia que o Windows conta (sensor-host/NucleosDoPc.cs).
 * A preferência é leve: o Windows ainda usa os outros núcleos se precisar. Só vale onde há ganho conhecido:
 *   'cache'     Ryzen X3D de dois blocos: o bloco com o cache extra (no 9950X3D2, em que os dois têm, um deles, para o
 *               jogo não ficar partido entre os dois)
 *   'rapidos'   Intel com dois tipos de núcleo: os rápidos, quando eles sozinhos já aguentam um jogo moderno
 * Nos outros casos fica com o Windows: 'poucos' (os rápidos não bastam), 'estacionado' (o driver da AMD escolheu o outro
 * bloco para este jogo), 'iguais' (não há o que escolher) ou 'sem-leitura'.
 */
const CACHE_EXTRA = 64 * 1024 * 1024; // o L3 comum tem 32 MB por bloco; com o cache extra, 96
/** Os consoles de hoje têm 8 núcleos com 2 linhas cada, e é para isso que os jogos são feitos. */
const LINHAS_DE_UM_JOGO = 16;
/** Um bloco de 6 núcleos (7900X3D, 9900X3D) também serve: é o mesmo que o driver da AMD usa nesses modelos. */
const LINHAS_DE_UM_BLOCO = 12;

const ids = (nucleos) => nucleos.map((n) => n.id);
const parado = (nucleos) => nucleos.filter((n) => n.parado).length > nucleos.length / 2;

function porCache(nucleos, caches) {
  const blocos = new Map();
  for (const n of nucleos) {
    const chave = `${n.grupo}:${n.cache}`;
    if (!blocos.has(chave)) blocos.set(chave, { nucleos: [], bytes: caches.find((c) => c.grupo === n.grupo && c.logico === n.cache)?.bytes || 0 });
    blocos.get(chave).nucleos.push(n);
  }
  return [...blocos.values()];
}

/** → { motivo, ids }: com `ids` vazio, nada muda. */
function escolherNucleos({ nucleos = [], caches = [] } = {}) {
  if (!nucleos.length) return { motivo: 'sem-leitura', ids: [] };
  const classe = Math.max(...nucleos.map((n) => n.classe));
  const rapidos = nucleos.filter((n) => n.classe === classe);
  if (rapidos.length < nucleos.length) return rapidos.length >= LINHAS_DE_UM_JOGO ? { motivo: 'rapidos', ids: ids(rapidos) } : { motivo: 'poucos', ids: [] };
  const blocos = porCache(nucleos, caches);
  const maior = Math.max(...blocos.map((b) => b.bytes));
  if (blocos.length !== 2 || maior < CACHE_EXTRA) return { motivo: 'iguais', ids: [] };
  const bons = blocos.filter((b) => b.bytes === maior && b.nucleos.length >= LINHAS_DE_UM_BLOCO);
  if (!bons.length) return { motivo: 'poucos', ids: [] };
  const acordado = bons.find((b) => !parado(b.nucleos));
  if (acordado) return { motivo: 'cache', ids: ids(acordado.nucleos) };
  return blocos.every((b) => parado(b.nucleos)) ? { motivo: 'cache', ids: ids(bons[0].nucleos) } : { motivo: 'estacionado', ids: [] };
}

/*
 * Programas de fundo que podem andar devagar enquanto o jogo está aberto: nuvem de arquivos, atualizadores e auxiliares
 * sem tela. De fora de propósito: chamadas, música, gravação, navegadores, a Steam (a sobreposição dela roda no jogo), o que cuida de mouse,
 * teclado e luzes, e tudo o que é do Windows ou de antivírus.
 */
const FUNDO = Object.freeze([
  'OneDrive', 'OneDrive.Sync.Service', 'FileCoAuth', 'GoogleDriveFS', 'Dropbox', 'iCloudServices', 'iCloudDrive', 'iCloudPhotos', 'MEGAsync', 'pCloud', 'Nextcloud',
  'MicrosoftEdgeUpdate', 'GoogleUpdate', 'updater', 'BraveUpdate', 'jusched', 'jucheck', 'SoftwareUpdate',
  'Creative Cloud', 'Creative Cloud Helper', 'Adobe Desktop Service', 'AdobeIPCBroker', 'AdobeNotificationClient', 'Adobe CEF Helper', 'CCXProcess', 'CCLibrary', 'CoreSync', 'AdobeCollabSync', 'AdobeARM',
  'PhoneExperienceHost', 'CrossDeviceService', 'EpicWebHelper', 'EABackgroundService', 'GOG Galaxy Notifications Renderer'
]);

module.exports = { escolherNucleos, FUNDO };
