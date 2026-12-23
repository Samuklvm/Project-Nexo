/*
 * Cliente do serviço do Nexo (v0.11.18, item 59): a tela roda sem administrador e pede ao serviço "NexoBroker" os
 * ajustes que precisam dele.
 *
 * createBroker({ net, run }) →
 *   pedir(verb, args, { timeout, guardada })  → o resultado do verbo; lança com `enviado` dizendo se o pedido chegou a
 *                                     sair. guardada: aceita a chave lida há pouco, para quem pergunta muitas vezes
 *   status()                        → { ligado, ausente, versao, verbos, sozinho, conta } (nunca lança)
 * podeUsar({ app, platform })     → este Nexo pode falar com o serviço?
 * comBroker({ broker, elevate, registrar }) → a mesma assinatura do elevate: tenta o serviço e, se ele não puder
 *   atender, pede a permissão do Windows como sempre. Um pedido que ficou sem resposta nunca é repetido pelo outro caminho.
 */
'use strict';

const Conversa = require('./conversa.cjs');
const { createLote } = require('./otimizador.cjs');
const { VERBOS } = require('./verbos.cjs');

const PIPE = '\\\\.\\pipe\\NexoBroker';
const CHAVE = 'HKLM\\SOFTWARE\\NexoDeviceCare\\Broker';
const PRAZO_MS = 30000;
const PRAZOS = { 'restore-point': 180000, 'optimizer-set': 120000 }; // a placa de rede pode demorar a voltar
const MAX_RESPOSTA = 1024 * 1024;
// O serviço refaz o pipe quando alguém entra ou sai do Windows; nesse instante o nome some.
const PIPE_VOLTANDO = new Set(['ENOENT', 'EBUSY']);
const TENTATIVAS = 8;
const ENTRE_TENTATIVAS_MS = 125;
const CHAVE_VALE_MS = 10 * 60000;

const lerPublica = (texto) => /Publica\s+REG_SZ\s+([A-Za-z0-9+/=]{80,100})/.exec(String(texto || ''))?.[1] || null;

const umaLinha = (texto) => String(texto).replace(/\s+/g, ' ').slice(0, 200);

function createBroker({ net, run, platform = process.platform, pipe = PIPE }) {
  let lida = null; // { chave, em }: ler o Registro abre um programa, e não vale a pena a cada 10 s no meio de um jogo
  async function publica(guardada) {
    if (platform !== 'win32') return null;
    if (guardada && lida && Date.now() - lida.em < CHAVE_VALE_MS) return lida.chave;
    const r = await run('reg', ['query', CHAVE, '/v', 'Publica', '/reg:64']);
    const chave = r.code === 0 ? lerPublica(r.stdout) : null;
    lida = chave && { chave, em: Date.now() };
    return chave;
  }

  function conversar(chave, corpo, timeout) {
    return new Promise((resolve, reject) => {
      const conversa = Conversa.abrir(chave);
      const socket = net.connect(pipe);
      let guardado = '';
      let host = null;
      let enviado = false;
      let acabou = false;
      const fim = (erro, valor) => {
        if (acabou) return;
        acabou = true;
        clearTimeout(relogio);
        socket.destroy();
        if (erro) reject(Object.assign(erro, { enviado })); else resolve(valor);
      };
      const relogio = setTimeout(() => fim(new Error('o serviço do Nexo não respondeu a tempo')), timeout);
      const linha = (texto) => {
        if (!host) {
          ({ host } = conversa.receber(texto));
          enviado = true;
          socket.write(`${conversa.pedir(corpo)}\n`);
          return;
        }
        fim(null, { host, ...JSON.parse(conversa.ler(texto)) });
      };
      socket.setEncoding('utf8');
      socket.on('connect', () => socket.write(`${conversa.ola}\n`));
      socket.on('data', (pedaco) => {
        guardado += pedaco;
        if (guardado.length > MAX_RESPOSTA) { fim(new Error('resposta do serviço grande demais')); return; }
        try {
          const prontas = guardado.split('\n');
          guardado = prontas.pop();
          prontas.forEach((texto) => { if (!acabou) linha(texto); });
        } catch (erro) { fim(erro); }
      });
      socket.on('error', (erro) => fim(erro));
      socket.on('close', () => fim(new Error('o serviço do Nexo fechou a conversa')));
    });
  }

  async function conversarComEspera(chave, corpo, timeout) {
    for (let tentativa = 1; ; tentativa += 1) {
      try { return await conversar(chave, corpo, timeout); } catch (erro) {
        if (erro.enviado || !PIPE_VOLTANDO.has(erro.code) || tentativa === TENTATIVAS) throw erro;
        await new Promise((resolve) => { setTimeout(resolve, ENTRE_TENTATIVAS_MS); });
      }
    }
  }

  async function pedir(verb, args = {}, { timeout = PRAZOS[verb] || PRAZO_MS, guardada = false } = {}) {
    const chave = await publica(guardada);
    if (!chave) throw Object.assign(new Error('o serviço do Nexo não está instalado'), { enviado: false, ausente: true });
    const r = await conversarComEspera(chave, JSON.stringify({ verb, args }), timeout).catch((erro) => { lida = null; throw erro; });
    if (r.ok !== true) throw Object.assign(new Error(String(r.error || 'o serviço do Nexo recusou o pedido').slice(0, 200)), { enviado: true, recusado: true });
    return { host: r.host, ...r.result };
  }

  async function status() {
    try {
      const r = await pedir('status', {}, { timeout: 5000 });
      return { ligado: true, versao: r.host, verbos: Array.isArray(r.verbs) ? r.verbs.map(String) : [], sozinho: r.solo === true, conta: String(r.account || '') };
    } catch (erro) { return { ligado: false, ausente: erro.ausente === true, versao: null, verbos: [], motivo: erro.message }; }
  }

  return { pedir, status };
}

/**
 * Só o Nexo instalado é atendido. Aberto com a porta de depuração, qualquer programa poderia mandar na tela dele e, por
 * ela, no serviço: aí o Nexo pede a permissão do Windows como sempre.
 */
const DEPURACAO = ['remote-debugging-port', 'remote-debugging-pipe'];
const podeUsar = ({ app, platform = process.platform }) => platform === 'win32' && app.isPackaged === true && !DEPURACAO.some((chave) => app.commandLine.hasSwitch(chave));

function comBroker({ broker, elevate, registrar = () => {} }) {
  const lote = createLote({ broker, elevate, registrar });
  return async function elevar(task, args = {}, options = {}) {
    if (task === 'optimizer-batch') return lote(args, options);
    const verbo = VERBOS[task];
    if (!verbo) return elevate(task, args, options);
    const pedido = verbo.montar(args); // argumento inválido lança aqui, antes de qualquer pedido
    try {
      const result = verbo.ler(await broker.pedir(pedido.verb, pedido.args, options.timeout ? { timeout: options.timeout } : {}));
      return { declined: false, code: 0, result, via: 'servico' };
    } catch (erro) {
      if (!erro.ausente) registrar(`${task}: ${umaLinha(erro.message)}`);
      // Recusado: o serviço respondeu que não fez, então o caminho de sempre pode tentar. Enviado e sem resposta: pode ter
      // sido feito, e repetir pediria a permissão do Windows à toa.
      if (!erro.enviado || erro.recusado) return elevate(task, args, options);
      return { declined: false, code: 1, result: { ok: false, note: erro.message, failed: [] }, via: 'servico' };
    }
  };
}

module.exports = { PIPE, CHAVE, comBroker, createBroker, lerPublica, podeUsar };
