/*
 * A mesa de ajustes do Linux (v0.11.21, itens 13 e 18): a pessoa digita a senha do sistema UMA vez, no clique dela, e o
 * Nexo pode experimentar os ajustes da lista enquanto a mesa está aberta. Fechou a mesa, ou o Nexo, tudo volta. O que ela
 * pode tocar está escrito na própria casca (linux/mesa-casca.cjs), e não aqui.
 *
 *   createMesa({ fs }) → {
 *     abrir()                → { ok, motivo }   motivo: 'recusado' (fechou a senha) · 'sem-permissao' · 'ocupada' · 'caiu'
 *     guarda(arquivo), poe(arquivo, valor), zram(disco, tipo) → o valor lido de volta; recusado vira erro com .motivo
 *     fica(arquivo), solta(arquivo), zramFica(disco, reiniciando), volta() → true, ou erro
 *     fila(placa, kbit), filaFica(), filaSai(placa), avisos(placa, ligado, µs), avisosFica(), envio(jeito), envioFica(), eco(endereço)   a rede
 *     fechar()               espera a casca devolver tudo e sair
 *     aberta() }
 */
'use strict';

const { spawn } = require('node:child_process');
const readline = require('node:readline');
const { linuxTool, systemTool } = require('../system-path.cjs');
const { CASCA } = require('./mesa-casca.cjs');

const RECUSOU = 126;
const SEM_PERMISSAO = 127;
/** Trocar a compressão devolve à memória o que estava guardado: com 1 GB guardado, são alguns segundos. */
const PRAZO_MS = 90000;
const FECHAR_MS = 60000;

class ErroDaMesa extends Error {
  constructor(motivo) { super(motivo); this.name = 'ErroDaMesa'; this.motivo = motivo; }
}

function createMesa({ exe = linuxTool, spawnFn = spawn, prazoMs = PRAZO_MS, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  let filho = null;
  let saiu = null;
  let espera = null; // quem aguarda a próxima linha
  let fila = Promise.resolve();

  const responder = (linha) => { const quem = espera; espera = null; quem?.(linha); };
  const proxima = (ms) => new Promise((resolve) => {
    const relogio = ms ? setTimer(() => responder(null), ms) : null;
    espera = (linha) => { clearTimer(relogio); resolve(linha); };
  });

  async function abrir() {
    if (filho) return { ok: true, motivo: '' };
    const pkexec = exe('pkexec');
    if (!pkexec) return { ok: false, motivo: 'sem-permissao' };
    const este = spawnFn(pkexec, ['--disable-internal-agent', systemTool('sh'), '-c', CASCA, 'nexo-mesa'], { stdio: ['pipe', 'pipe', 'ignore'] });
    filho = este;
    este.stdin.on('error', () => { /* a casca saiu antes: o fim já conta */ });
    readline.createInterface({ input: este.stdout }).on('line', responder);
    saiu = new Promise((resolve) => {
      const acabou = (codigo) => { filho = null; responder(null); resolve(codigo); };
      este.once('error', () => acabou(SEM_PERMISSAO));
      este.once('close', acabou);
    });
    const linha = await proxima(0); // sem prazo: a pessoa pode demorar para digitar a senha
    if (linha === 'pronta') return { ok: true, motivo: '' };
    este.stdin.end();
    const codigo = await saiu;
    if (linha === 'ocupada') return { ok: false, motivo: 'ocupada' };
    return { ok: false, motivo: { [RECUSOU]: 'recusado', [SEM_PERMISSAO]: 'sem-permissao' }[codigo] || 'caiu' };
  }

  /** Um pedido por vez, porque a resposta não diz de quem é. */
  function pedir(...partes) {
    const feita = fila.then(async () => {
      if (!filho) throw new ErroDaMesa('fechada');
      const resposta = proxima(prazoMs);
      filho.stdin.write(`${partes.join(' ')}\n`);
      const linha = await resposta;
      if (linha === null) { filho?.stdin.end(); throw new ErroDaMesa('caiu'); }
      const [estado, valor = ''] = linha.split(' ');
      if (estado !== 'ok') throw new ErroDaMesa(valor || 'recusou');
      return valor;
    });
    fila = feita.catch(() => {});
    return feita;
  }

  async function fechar() {
    await fila;
    if (!filho) return true;
    filho.stdin.end();
    let relogio;
    const codigo = await Promise.race([saiu, new Promise((resolve) => { relogio = setTimer(() => resolve(null), FECHAR_MS); })]);
    clearTimer(relogio);
    return codigo === 0;
  }

  return {
    abrir, fechar,
    aberta: () => Boolean(filho),
    guarda: (arquivo) => pedir('guarda', arquivo),
    poe: (arquivo, valor) => pedir('poe', arquivo, valor),
    zram: (disco, tipo) => pedir('zram', disco, tipo),
    fica: (arquivo) => pedir('fica', arquivo).then(() => true),
    solta: (arquivo) => pedir('solta', arquivo).then(() => true),
    /** reiniciando: vale também para o próximo início, onde o sistema deixa. */
    zramFica: (disco, reiniciando = true) => pedir('zramfica', disco, reiniciando ? 'fica' : 'solta').then(() => true),
    volta: () => pedir('volta').then(() => true),
    fila: (placa, kbit) => pedir('fila', placa, kbit),
    filaFica: () => pedir('filafica').then(() => true),
    filaSai: (placa) => pedir('filasai', placa).then(() => true),
    avisos: (placa, ligado, us) => pedir('avisos', placa, ligado ? 'on' : 'off', us),
    avisosFica: () => pedir('avisosfica').then(() => true),
    envio: (jeito) => pedir('envio', jeito),
    envioFica: () => pedir('enviofica').then(() => true),
    eco: (endereco) => pedir('eco', endereco)
  };
}

module.exports = { createMesa, ErroDaMesa };
