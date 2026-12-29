/*
 * A placa de rede no Linux (v0.11.21, itens 24 e 71): três ajustes que só ficam quando a medição melhora. Precisam da senha do
 * sistema (linux/mesa.cjs) e valem até reiniciar.
 *
 *   fila    o envio deste PC passa por uma fila organizada (CAKE; sem ele, fq_codel), a 90% do que a internet aguenta. A
 *           fila sai do modem, onde ninguém a organiza, e vem para cá. Mede com a internet cheia antes e depois.
 *           Só ajuda com o envio DESTE PC: o download e os outros aparelhos dependem do roteador.
 *   envio   onde a fila não cabe (notebook, VPN, fila de outro programa): o jeito BBR de enviar, que mede o caminho e não
 *           enche a fila do modem. Mede igual à fila, e a velocidade do envio não pode cair.
 *   avisos  a placa junta alguns pacotes antes de chamar o processador (interrupt coalescing). Sem essa espera, cada um
 *           chega na hora e o processador trabalha mais. Mede o ping até o roteador: com, sem, sem, com.
 *
 *   createAjustesRede({ fs, run, mesa, medir, ultima, guardado, guardar, now, sleep }) → {
 *     ver()           → null, ou { placa, fila: { estado, porque, item }, envio: { … }, avisos: { … } }   estado: 'ligada' · 'pode' · 'nao'
 *     organizar()     → { ficou, item, antes, depois }     quanto o ping sobe com o envio cheio, em ms
 *     enviar()        → o mesmo, com o jeito de enviar
 *     responder()     → { ficou, item, antes, depois }     o ping até o roteador, em ms
 *     desfazer(item)  → true; um item de antes do último reinício já voltou sozinho }
 */
'use strict';

const { linuxTool } = require('../system-path.cjs');

const PRAZO_MS = 5000;
const TESTE_VALE_MS = 30 * 60000;
const SOBE_POUCO_MS = 30; // o mesmo limite do teste da internet cheia (net/rpm.cjs)
const MELHORA_MS = 15;
const GANHO_MS = 0.1; // no ping até o roteador: menos que isso ninguém sente
const ASSENTA_MS = 1500;
const MARCA = '4e58';
const PARTE = 0.9;
const RITMO = '/proc/sys/net/ipv4/tcp_congestion_control';
const BBR = 'bbr';
const ENVIO_MINIMO = 0.8; // do que a internet enviava antes

const media = (a, b) => (a + b) / 2;
const extraDoEnvio = (medida) => (medida?.envio?.ping ?? Number.NaN) - (medida?.parada?.ping ?? Number.NaN);

/** /proc/net/route → a placa e o roteador por onde a internet sai (a rota de menor custo). */
function interpretarRota(texto) {
  const rotas = String(texto).split('\n').slice(1).map((l) => l.trim().split(/\s+/)).filter((c) => c[1] === '00000000' && c[7] === '00000000' && c[2] !== '00000000');
  const melhor = rotas.sort((a, b) => Number(a[6]) - Number(b[6]))[0];
  if (!melhor) return null;
  return { placa: melhor[0], roteador: melhor[2].match(/../g).reverse().map((h) => Number.parseInt(h, 16)).join('.') };
}
/** `tc qdisc show dev X` → a marca da fila principal: "0" é a do próprio Linux. */
const interpretarFila = (texto) => /^qdisc \w+ ([0-9a-f]*): (?:.* )?root\b/m.exec(String(texto))?.[1] ?? null;
/** `ethtool -c X` → { ligado, us }, ou null quando a placa não oferece. */
function interpretarEspera(texto) {
  const us = /^rx-usecs:\s*(\d+)/m.exec(texto)?.[1];
  return us === undefined ? null : { ligado: /^Adaptive RX: on\b/m.test(texto), us: Number(us) };
}
const doEco = (texto) => { const [meio, pior] = String(texto).split('/').map(Number); return { meio, pior }; };

/** com e sem: duas medições de cada, em ordem trocada. Só vale o ganho maior que o dobro da diferença entre iguais. */
function valeAPena([com1, com2], [sem1, sem2]) {
  const ganho = media(com1.meio, com2.meio) - media(sem1.meio, sem2.meio);
  const ruido = Math.max(Math.abs(com1.meio - com2.meio), Math.abs(sem1.meio - sem2.meio));
  return ganho >= GANHO_MS && ganho > 2 * ruido && media(sem1.pior, sem2.pior) <= media(com1.pior, com2.pior) + GANHO_MS;
}

function createAjustesRede({ fs, run, mesa, medir, ultima, guardado, guardar, achar = linuxTool, now = Date.now, sleep = (ms) => new Promise((pronto) => { setTimeout(pronto, ms); }) }) {
  const ler = (arquivo) => fs.readFile(arquivo, 'utf8').then((texto) => texto.trim(), () => '');
  const existe = (arquivo) => fs.stat(arquivo).then(() => true, () => false);
  const inicio = () => ler('/proc/sys/kernel/random/boot_id');
  const saida = async (nome, args) => { const exe = achar(nome); return exe ? String((await run(exe, args, PRAZO_MS)).stdout) : ''; };

  async function notebook() {
    const fontes = await fs.readdir('/sys/class/power_supply').catch(() => []);
    const tipos = await Promise.all(fontes.map(async (f) => [await ler(`/sys/class/power_supply/${f}/type`), await ler(`/sys/class/power_supply/${f}/scope`)]));
    return tipos.some(([tipo, alcance]) => tipo === 'Battery' && alcance !== 'Device'); // o mouse sem fio também tem bateria
  }
  async function placa() {
    const rota = interpretarRota(await ler('/proc/net/route'));
    if (!rota || !/^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,14}$/.test(rota.placa)) return null;
    const pasta = `/sys/class/net/${rota.placa}`;
    const [fisica, semFio] = await Promise.all([existe(`${pasta}/device`), existe(`${pasta}/wireless`)]);
    return { ...rota, fisica, semFio };
  }
  /** O que o Nexo deixou ligado desde que o PC iniciou. */
  async function deixado(peca) {
    const item = guardado()?.[peca];
    return item && item.boot === await inicio() ? item : null;
  }
  const lembrar = (peca, item) => guardar({ ...guardado(), [peca]: item });

  /** O envio deste PC derruba o ping, num teste recente? '' é sim. */
  function doTeste() {
    if (!(now() - ultima()?.at <= TESTE_VALE_MS)) return 'sem-teste';
    return extraDoEnvio(ultima()) > SOBE_POUCO_MS ? '' : 'boa';
  }
  async function verFila({ placa: nome, fisica }) {
    const marca = interpretarFila(await saida('tc', ['qdisc', 'show', 'dev', nome]));
    if (marca === MARCA) return { estado: 'ligada', item: await deixado('fila') || { peca: 'fila', placa: nome, boot: await inicio() } };
    let porque = '';
    if (marca === null) porque = 'sem-tc';
    else if (!fisica) porque = 'virtual';
    else if (marca !== '0') porque = 'alguem';
    else if (await notebook()) porque = 'notebook';
    else porque = doTeste();
    return { estado: porque ? 'nao' : 'pode', porque };
  }
  async function temBbr() {
    if ((await ler('/proc/sys/net/ipv4/tcp_available_congestion_control')).split(' ').includes(BBR)) return true;
    return /\/tcp_bbr\.ko/.test(await ler(`/lib/modules/${await ler('/proc/sys/kernel/osrelease')}/modules.dep`));
  }
  async function verEnvio(fila) {
    const jeito = await ler(RITMO);
    const item = await deixado('envio');
    if (jeito === BBR) return item ? { estado: 'ligada', item } : { estado: 'nao', porque: 'ja' };
    if (fila.estado !== 'nao') return { estado: 'nao', porque: 'fila' }; // ela cuida de tudo o que sai, e não só do TCP
    const porque = !jeito || !await temBbr() ? 'sem-bbr' : doTeste();
    return { estado: porque ? 'nao' : 'pode', porque, jeito };
  }
  async function verAvisos({ placa: nome, fisica, semFio }) {
    if (!fisica || semFio) return { estado: 'nao', porque: semFio ? 'sem-fio' : 'virtual' };
    if (!achar('ethtool') || !achar('ping')) return { estado: 'nao', porque: 'sem-ethtool' };
    const agora = interpretarEspera(await saida('ethtool', ['-c', nome]));
    if (!agora) return { estado: 'nao', porque: 'nao-tem' };
    const nenhuma = !agora.ligado && agora.us === 0;
    const item = await deixado('avisos');
    if (item && item.placa === nome && nenhuma) return { estado: 'ligada', item };
    return nenhuma ? { estado: 'nao', porque: 'ja' } : { estado: 'pode', porque: '', agora };
  }
  async function ver() {
    const esta = await placa();
    if (!esta) return null;
    const [fila, avisos] = await Promise.all([verFila(esta), verAvisos(esta)]);
    return { placa: esta.placa, fila, envio: await verEnvio(fila), avisos };
  }

  /** O que a tarefa não mandou ficar volta quando a mesa fecha, inclusive se ela falhar no meio. */
  async function comMesa(tarefa) {
    const { ok, motivo } = await mesa.abrir();
    if (!ok) throw new Error(motivo);
    try { return await tarefa(); } finally { await mesa.fechar(); }
  }

  /** Muda, enche a internet de novo e compara com o teste de antes. */
  async function comEnvioCheio(teste, mudar) {
    return comMesa(async () => {
      const { item, ficar, minimo = 0 } = await mudar();
      const antes = extraDoEnvio(teste);
      // Compara com a internet parada mais calma das duas: um resto de envio na segunda medição não pode parecer melhora.
      const nova = await medir();
      const depois = Math.max(0, nova.envio.ping - Math.min(nova.parada.ping, teste.parada.ping));
      const lento = minimo > 0 && !(nova.envio.mbps >= teste.envio.mbps * minimo);
      if (lento || !(antes - depois >= MELHORA_MS && depois <= antes / 2)) return { ficou: false, item, antes, depois };
      await ficar();
      lembrar(item.peca, { ...item, antes: item.antes ?? antes, depois });
      return { ficou: true, item, antes, depois };
    });
  }
  async function organizar() {
    const esta = await placa();
    if (!esta || (await verFila(esta)).estado !== 'pode') throw new Error('mudou');
    const teste = ultima();
    const kbit = Math.max(100, Math.floor(teste.envio.mbps * 1000 * PARTE));
    return comEnvioCheio(teste, async () => {
      const tipo = await mesa.fila(esta.placa, kbit);
      return { item: { peca: 'fila', placa: esta.placa, tipo, mbps: kbit / 1000, boot: await inicio() }, ficar: mesa.filaFica };
    });
  }
  async function enviar() {
    const esta = await placa();
    const { estado, jeito } = esta ? await verEnvio(await verFila(esta)) : {};
    if (estado !== 'pode') throw new Error('mudou');
    return comEnvioCheio(ultima(), async () => {
      await mesa.envio(BBR);
      return { item: { peca: 'envio', placa: esta.placa, antes: jeito, boot: await inicio() }, ficar: mesa.envioFica, minimo: ENVIO_MINIMO };
    });
  }

  async function responder() {
    const esta = await placa();
    const { estado, agora } = esta ? await verAvisos(esta) : {};
    if (estado !== 'pode') throw new Error('mudou');
    const por = async (ligado, us) => { await mesa.avisos(esta.placa, ligado, us); await sleep(ASSENTA_MS); };
    const eco = async () => doEco(await mesa.eco(esta.roteador));
    return comMesa(async () => {
      const com1 = await eco();
      await por(false, 0);
      const sem = [await eco(), await eco()];
      await por(agora.ligado, agora.us);
      const com = [com1, await eco()];
      const antes = media(com[0].meio, com[1].meio);
      const depois = media(sem[0].meio, sem[1].meio);
      const item = { peca: 'avisos', placa: esta.placa, antes: agora, boot: await inicio() };
      if (!valeAPena(com, sem)) return { ficou: false, item, antes, depois };
      await por(false, 0);
      await mesa.avisosFica();
      lembrar('avisos', item);
      return { ficou: true, item, antes, depois };
    });
  }

  async function desfazer(item) {
    const outro = item.peca === 'envio' && await ler(RITMO) !== BBR; // alguém já trocou: não há o que devolver
    if (item.boot === await inicio() && !outro) {
      await comMesa(async () => {
        if (item.peca === 'fila') { await mesa.filaSai(item.placa); return; }
        if (item.peca === 'envio') { await mesa.envio(item.antes); await mesa.envioFica(); return; }
        await mesa.avisos(item.placa, item.antes.ligado, item.antes.us);
        await mesa.avisosFica();
      });
    }
    lembrar(item.peca, null);
    return true;
  }

  return { ver, organizar, enviar, responder, desfazer };
}

/** O formato que a tela guarda no Diário e devolve para desfazer. */
function itemDaRede(item) {
  if (!item || typeof item !== 'object' || !/^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,14}$/.test(item.placa) || !/^[0-9a-f-]{36}$/.test(item.boot)) return false;
  if (item.peca === 'fila') return true;
  if (item.peca === 'envio') return /^[a-z0-9_]{1,16}$/.test(item.antes);
  return item.peca === 'avisos' && typeof item.antes?.ligado === 'boolean' && Number.isInteger(item.antes.us) && item.antes.us >= 0 && item.antes.us < 1e6;
}

module.exports = { createAjustesRede, interpretarEspera, interpretarFila, interpretarRota, itemDaRede, valeAPena };
