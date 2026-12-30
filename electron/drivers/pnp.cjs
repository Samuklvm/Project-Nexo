/*
 * Os aparelhos do PC e o driver de cada um, pela leitura do coletor ("Nexo.SensorHost.exe --drivers", sensor-host/DriversDoPc.cs),
 * que pergunta direto ao Plug and Play. O PowerShell levava de dezenas de segundos a mais de um minuto na mesma lista.
 *
 * createPnp({ coletor }) → .ler() → a lista crua, ou null se o coletor não respondeu (aí vale a leitura antiga).
 *   coletor: async () => a linha em JSON. Dois pedidos ao mesmo tempo dividem a mesma leitura.
 * daPagina(lista), daVerificacao(lista) e semDriver(lista) devolvem o que os scripts do PowerShell devolviam, sem limpar: quem
 *   limpa é quem já limpava (electron/drivers.cjs e electron/deep-scan/leitura.cjs).
 */
'use strict';

const PRINCIPAIS = new Set(['DISPLAY', 'NET', 'MEDIA', 'SYSTEM', 'HDC', 'SCSIADAPTER', 'BLUETOOTH']);
const DE_FORA = new Set(['PROCESSOR', 'VOLUME', 'VOLUMESNAPSHOT', 'LEGACYDRIVER', 'COMPUTER', 'SOFTWAREDEVICE', 'SOFTWARECOMPONENT', 'EXTENSION', 'PRINTQUEUE', 'AUDIOENDPOINT']);
/** Da nota 0x80000000 para cima, o Windows diz que o pacote não tem assinatura em que ele confie. */
const SEM_ASSINATURA = 0x80000000;
const MAX = 2000;

const classe = (a) => String(a.classe ?? '').toUpperCase();
const daMicrosoft = (a) => /^Microsoft/i.test(String(a.provedor ?? ''));
/** "10DE:2504" do primeiro código do aparelho (PCI ou USB). */
function par(ids) {
  const [, , fabricante, , aparelho] = /(VEN|VID)_([0-9A-F]{4}).*?(DEV|PID)_([0-9A-F]{4})/i.exec(String(ids?.[0] ?? '')) ?? [];
  return fabricante ? `${fabricante}:${aparelho}`.toUpperCase() : '';
}
/** Os códigos exatos, os parecidos e os dos componentes que o driver da peça criou ("SWC\..."): eles vêm no mesmo conjunto. */
const codigos = (a, lista) => ({
  hwids: (a.ids ?? []).slice(0, 6), compat: (a.compativeis ?? []).slice(0, 6),
  partes: lista.filter((f) => f.pai !== null && lista[f.pai] === a && classe(f) === 'SOFTWARECOMPONENT').flatMap((f) => (f.ids ?? []).slice(0, 1)).slice(0, 6)
});
const linha = (lista) => (a) => ({
  name: a.nome, cls: classe(a), provider: a.provedor, maker: a.fabricante, version: a.versao, date: a.data, ids: par(a.ids),
  signed: Number.isInteger(a.rank) ? a.rank < SEM_ASSINATURA : null, inf: a.inf,
  nota: a.rank, ...codigos(a, lista)
});
const comDriver = (lista) => lista.filter((a) => a.nome && a.classe && a.inf);
const principal = (a) => PRINCIPAIS.has(classe(a));
/** Da classe SYSTEM, só os de fabricante (chipset, ME, PSP): os da própria Microsoft são centenas e não mudam nada. */
const contaNaPagina = (a) => principal(a) && (classe(a) !== 'SYSTEM' || !daMicrosoft(a));

function daPagina(lista) {
  const todos = comDriver(lista);
  const resto = todos.filter((a) => !principal(a) && !DE_FORA.has(classe(a)));
  const doWindows = resto.filter(daMicrosoft);
  return {
    devices: todos.filter(contaNaPagina).map(linha(lista)), others: resto.filter((a) => !daMicrosoft(a)).map(linha(lista)),
    genericDevices: doWindows.map(linha(lista)), generic: doWindows.length
  };
}
const daVerificacao = (lista) => comDriver(lista).filter(contaNaPagina).map(linha(lista));
/** Os que o Windows não conseguiu ligar, com o código do erro. */
const semDriver = (lista) => lista.filter((a) => a.problema > 0).map((a) => ({ name: a.nome, code: a.problema, cls: a.classe, ids: par(a.ids), ...codigos(a, lista) }));

function createPnp({ coletor }) {
  let emCurso = null;
  async function perguntar() {
    try {
      const lido = JSON.parse(String(await coletor()));
      const lista = Array.isArray(lido) ? lido.slice(0, MAX).filter((a) => a && typeof a === 'object' && (a.ids == null || Array.isArray(a.ids))) : [];
      return lista.length ? lista : null; // um PC sem aparelho nenhum não existe: foi a leitura que falhou
    } catch { return null; }
  }
  return {
    ler() {
      emCurso ??= perguntar().finally(() => { emCurso = null; });
      return emCurso;
    }
  };
}

module.exports = { createPnp, daPagina, daVerificacao, semDriver };
