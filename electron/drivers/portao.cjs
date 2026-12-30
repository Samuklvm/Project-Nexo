/*
 * Antes de instalar um driver (v0.11.21, item 60). O endereço oficial, o começo do arquivo, o hash do fabricante e a assinatura já
 * são conferidos por quem baixa e por quem instala (electron/driver-download.cjs e electron/elevate/drivers-e-restauracao.cjs).
 * Aqui ficam as duas perguntas que faltavam:
 *   pacote(arquivo, tipo) → { nome, driver, malicioso } do primeiro .sys do pacote que está na lista de drivers perigosos, ou null
 *   precisaDaChave(id)    → true quando o cartão mexe no disco, no firmware ou no chip de segurança e o BitLocker está ligado (ou não
 *                           deu para saber): a tela lembra da chave de recuperação antes
 * O pacote é aberto numa pasta temporária só para ler, sem administrador, e a pasta some no fim. O que vai ser instalado é conferido
 * de novo, pela assinatura, dentro da janela de administrador. Instalador em .exe não dá para abrir sem rodar: os drivers dele são
 * conferidos depois, com os que estão em uso (electron/imunidade/windows.cjs).
 */
'use strict';

const ABRIR_MS = 180000;
const VALE_MS = 10 * 60 * 1000;
/** As classes do Windows em que um driver novo pode fazer o próximo início pedir a chave do BitLocker. */
const DO_INICIO = /^(hdc|scsiadapter|firmware|securitydevices)$/i;

/** O tar do Windows abre o .zip, e o expand, o .cab. Os dois só tiram de lá os .sys. */
const abrir = (arquivo, tipo, pasta) => (tipo === 'zip' ? ['tar', ['-xf', arquivo, '-C', pasta, '*.[sS][yY][sS]']] : ['expand', ['-F:*.sys', arquivo, pasta]]);

function createPortao({ fs, path, pasta, rodar, ferramenta, perigosos, pnp, cartao, pecasDe, bitlocker, now = Date.now }) {
  let lido = { em: -Infinity, estado: null };

  async function pacote(arquivo, tipo) {
    await fs.mkdir(pasta(), { recursive: true });
    const dir = await fs.mkdtemp(path.join(pasta(), 'conferir-'));
    try {
      const [programa, args] = abrir(arquivo, tipo, dir);
      await rodar(ferramenta(programa), args, ABRIR_MS); // sem nenhum .sys lá dentro, o programa reclama e a pasta fica vazia
      return (await perigosos.doPacote(dir))?.[0] ?? null;
    } catch { return null; } finally { await fs.rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {}); }
  }

  async function estadoDoBitlocker() {
    if (now() - lido.em > VALE_MS) lido = { em: now(), estado: await bitlocker().catch(() => 'desconhecido') };
    return lido.estado;
  }
  const comBitlocker = async () => ['ativo', 'desconhecido'].includes(await estadoDoBitlocker());
  async function precisaDaChave(id) {
    const item = cartao(id);
    if (!item) return false;
    const pecas = pecasDe(item);
    const mexe = (await pnp.ler())?.some((aparelho) => DO_INICIO.test(String(aparelho.classe)) && pecas.includes(aparelho.nome)) === true;
    return mexe && comBitlocker();
  }
  /** O que já protege este PC, para o topo da página de Drivers: true, false, ou fora da lista quando não deu para ler. */
  async function selos({ hvci, malha }) {
    const [disco, nucleo] = await Promise.all([estadoDoBitlocker(), hvci().catch(() => null)]);
    const lidos = { hvci: nucleo, bitlocker: { ativo: true, desligado: false }[disco], malha };
    return Object.fromEntries(Object.entries(lidos).filter(([, valor]) => typeof valor === 'boolean'));
  }
  return { pacote, precisaDaChave, selos };
}

module.exports = { createPortao };
