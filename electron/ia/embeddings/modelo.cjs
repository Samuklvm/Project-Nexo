/*
 * O modelo da busca por sentido (v0.11.19): o que é, de onde vem e o download.
 *
 * bekko-embedding-v1-a8m (licença MIT, mais de 100 idiomas): vira texto em números neste PC, sem mandar nada para
 * fora. O app não traz o modelo: ele só é baixado quando a pessoa pede. Endereço preso a uma versão e SHA-256 fixo aqui:
 * se um byte for diferente, o arquivo é apagado. São só dados (pesos e vocabulário), nada que rode sozinho.
 *
 *   createModelo({ dir, fetch }) → { estado(), baixar(), cancelar(), remover(), arquivos() }
 */
'use strict';

const crypto = require('node:crypto');
const fsPadrao = require('node:fs');
const path = require('node:path');
const { lerDireto } = require('../../perf/leitura-direta.cjs');

const VERSAO = 'c721113d59a1d91b447450324f51c4b3332c924a';
const BASE = `https://huggingface.co/hotchpotch/bekko-embedding-v1-a8m/resolve/${VERSAO}`;
const CATALOGO = Object.freeze({
  id: 'bekko-v1-a8m-256',
  nome: 'bekko-embedding-v1-a8m',
  arquivos: Object.freeze([
    Object.freeze({ papel: 'tokenizer', nome: 'tokenizer.json', url: `${BASE}/tokenizer.json`, bytes: 34363442, sha256: '8bd47075711f75a143d1b78e01a41cc65c1c591b00d3cfeffc23db07adce1392' }),
    Object.freeze({ papel: 'modelo', nome: 'model.onnx', url: `${BASE}/onnx/model.onnx`, bytes: 130099079, sha256: '96d8cc6199e96357b21b2fb12f6d7ffd2d4abc7b182fe94b5468fbd6dc819af7' })
  ])
});
const FOLGA = 1.1; // o servidor não pode mandar muito mais do que o arquivo tem
const ID = 'ia:sentido';
const PARADO_MS = 60000; // sem nenhum pedaço por 1 min: a conexão travou

function createModelo({ dir, fetch, fs = fsPadrao, catalogo = CATALOGO, log = () => {}, paradoMs = PARADO_MS, guarda = null }) {
  const pasta = path.join(dir, catalogo.id);
  const total = catalogo.arquivos.reduce((n, a) => n + a.bytes, 0);
  const caminho = (a) => path.join(pasta, a.nome);
  const tamanho = (arquivo) => { try { return fs.statSync(arquivo).size; } catch { return 0; } };
  let baixando = null; // { controle, promessa }
  let erro = null;
  let espera = ''; // 'medida' ou 'jogo': electron/net/bandwidth-guard.cjs

  const tem = (a) => tamanho(caminho(a)) > 0; // o nome final só existe depois de o SHA-256 bater
  const instalado = () => catalogo.arquivos.every(tem);
  const recebido = () => catalogo.arquivos.reduce((n, a) => n + (tem(a) ? a.bytes : Math.min(a.bytes, tamanho(`${caminho(a)}.part`))), 0);

  function estado() {
    return { id: catalogo.id, nome: catalogo.nome, bytes: total, instalado: instalado(), baixando: Boolean(baixando), pct: Math.min(100, Math.floor((recebido() / total) * 100)), erro, espera };
  }

  async function conferir(a, parte) {
    const soma = crypto.createHash('sha256');
    await lerDireto(fs.promises, parte, (pedaco) => soma.update(pedaco));
    if (soma.digest('hex') === a.sha256) return;
    fs.rmSync(parte, { force: true });
    throw Object.assign(new Error(`${a.nome}: o SHA-256 não bateu`), { codigo: 'hash' });
  }

  /** Continua de onde parou quando o servidor aceita (Range); senão, começa o arquivo de novo. */
  async function baixarUm(a, sinal, renovar) {
    const parte = `${caminho(a)}.part`;
    const ja = tamanho(parte);
    const r = await fetch(a.url, { signal: sinal, ...(ja ? { headers: { Range: `bytes=${ja}-` } } : {}) });
    if (r.status !== 416) {
      if (!r.ok || !r.body) throw Object.assign(new Error(`${a.nome}: HTTP ${r.status}`), { codigo: 'rede' });
      const continua = r.status === 206;
      let n = continua ? ja : 0;
      const vigia = guarda?.criarVigia(ID);
      const saida = fs.openSync(parte, continua ? 'a' : 'w');
      try {
        for await (const pedaco of r.body) {
          renovar();
          n += pedaco.length;
          if (n > a.bytes * FOLGA) throw Object.assign(new Error(`${a.nome}: maior do que devia`), { codigo: 'hash' });
          fs.writeSync(saida, pedaco);
          if (vigia?.() && n < a.bytes) return false; // sair do laço fecha a conexão; o que chegou fica
        }
      } finally { fs.closeSync(saida); }
    }
    await conferir(a, parte);
    fs.renameSync(parte, caminho(a));
    return true;
  }

  async function baixarQuandoDer(a, controle, renovar, soltar) {
    for (;;) {
      soltar();
      await guarda?.esperar(ID, { parou: () => controle.signal.aborted, aoEsperar: (motivo) => { espera = motivo; } });
      espera = '';
      controle.signal.throwIfAborted();
      renovar();
      if (await baixarUm(a, controle.signal, renovar)) return;
    }
  }

  async function tudo(controle) {
    let relogio = null;
    const renovar = () => { clearTimeout(relogio); relogio = setTimeout(() => controle.abort(), paradoMs); };
    try {
      fs.mkdirSync(pasta, { recursive: true });
      for (const a of catalogo.arquivos) if (!tem(a)) await baixarQuandoDer(a, controle, renovar, () => clearTimeout(relogio));
    } catch (e) {
      erro = controle.pedido ? null : e.codigo || (e.code === 'ENOSPC' ? 'espaco' : 'rede');
      if (erro) log('baixar', e);
    } finally { clearTimeout(relogio); baixando = null; espera = ''; guarda?.largar(ID); }
    return estado();
  }

  function baixar() {
    if (baixando) return baixando.promessa;
    erro = null;
    const controle = new AbortController();
    baixando = { controle };
    baixando.promessa = tudo(controle);
    return baixando.promessa;
  }

  async function cancelar() {
    if (!baixando) return estado();
    const { controle, promessa } = baixando;
    controle.pedido = true; // foi a pessoa: não é erro
    controle.abort();
    guarda?.acordar();
    return promessa;
  }

  async function remover() {
    await cancelar();
    erro = null;
    fs.rmSync(pasta, { recursive: true, force: true, maxRetries: 3 });
    return estado();
  }

  const arquivos = () => Object.fromEntries(catalogo.arquivos.map((a) => [a.papel, caminho(a)]));
  return { arquivos, baixar, cancelar, estado, id: catalogo.id, instalado, remover };
}

module.exports = { CATALOGO, createModelo };
