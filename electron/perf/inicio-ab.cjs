/*
 * O teste do WaitForIdleState (0.11.19, item 62). Do Windows 11 24H2 em diante, os programas do início esperam o PC
 * ficar ocioso para abrir. Com um SSD rápido e processador sobrando, tirar a espera pode ajudar; num PC modesto, tudo abre
 * junto e engasga. A Microsoft não documenta o valor, então o Nexo mede neste PC: cada login do Windows é um lado (com e
 * sem o ajuste, em ordem sorteada), dois logins fazem um par, e o par entra no A/B de src/cortex/sequential-ab.js, que
 * guarda a evidência entre um login e outro. O Nexo não reinicia nada: usa os logins que a pessoa já faz.
 *
 * No fim o valor volta sempre ao que era. Ajudou? A tela oferece ligar, e a mudança entra no Diário como qualquer outra.
 *
 *   createInicioAb({ ler, gravar, aplicar, sortear, now }) → { comecar(valor), sessao(medida), parar(), publico(), testando() }
 *   medida: { inicio: hora do login, valor: o que está no Registro, apps: { nome: ms até abrir }, depoisMs }
 *   cabeNoPc({ build, disco, nucleos, memoria }) → null ou o motivo de não caber
 */
'use strict';

const Ab = require('../../src/cortex/sequential-ab.js');
const { mediana } = require('./boot-optimizer.cjs');

const SEM_ESPERA = 0;              // o valor do ajuste; null é o padrão do Windows
const BUILD_24H2 = 26100;
const NUCLEOS = 8;
const MEMORIA = 12 * 1024 ** 3;
const MIN_APPS = 2;
const MAX_ABERTURA_MS = 10 * 60000; // depois disso foi a pessoa que abriu
const MAX_VAZIAS = 6;
const MAX_PARES = 15;
const PIOROU = 1.15;               // o Windows demorou 15% a mais para sossegar: não compensa
const MIN_DEPOIS = 3;
const IGUAL = 0.05;                // menos de 5% para um lado ou outro: ninguém percebe

const cabeNoPc = ({ build, disco, nucleos, memoria }) => {
  if (!(build >= BUILD_24H2)) return 'windows';
  if (!/^(nvme|17)$/i.test(String(disco || ''))) return 'disco';
  return nucleos >= NUCLEOS && memoria >= MEMORIA ? null : 'folga';
};

/** O ganho de um par: a mediana, entre os programas vistos nos dois lados, de quanto cada um abriu antes (em log). */
function ganhoDoPar({ com, sem }) {
  const iguais = Object.keys(com).filter((nome) => sem[nome] !== undefined);
  return iguais.length >= MIN_APPS ? mediana(iguais.map((nome) => Math.log((sem[nome] + 1000) / (com[nome] + 1000)))) : null;
}

function createInicioAb({ ler, gravar, aplicar, sortear = () => Math.random() < 0.5, now = Date.now }) {
  const estado = () => ler() || null;
  const novoPar = () => ({ ordem: sortear() ? ['com', 'sem'] : ['sem', 'com'], medidas: {} });
  const valorDe = (lado, antes) => (lado === 'com' ? SEM_ESPERA : antes);
  const ladoDeAgora = (e) => e.par.ordem[Object.keys(e.par.medidas).length];

  /** Prepara o próximo login. Só depois de gravado o valor é que o lado passa a contar. */
  async function preparar(e) {
    await aplicar(valorDe(ladoDeAgora(e), e.antes));
    gravar({ ...e, desde: now() });
  }
  async function comecar(valor) {
    if (estado()?.fase === 'testando') return;
    await preparar({ fase: 'testando', em: now(), antes: valor, ab: Ab.criar({ maxAmostras: MAX_PARES, minEfeito: IGUAL }), par: novoPar(), ganhos: [], depois: { com: [], sem: [] }, medido: 0, vazias: 0 });
  }
  async function terminar(e, veredito, { devolver = true } = {}) {
    if (devolver) await aplicar(e.antes);
    gravar({ fase: 'fim', em: e.em, fim: now(), veredito, pares: e.ganhos.length, ganhos: e.ganhos });
  }
  function vereditoDe(e) {
    const { veredito } = Ab.ler(e.ab);
    if (veredito !== 'melhor') return veredito;
    const { com, sem } = e.depois;
    return Math.min(com.length, sem.length) >= MIN_DEPOIS && mediana(com) > PIOROU * mediana(sem) ? 'pesou' : 'melhor';
  }

  /** Uma leitura da sessão de agora. Cada login conta uma vez, e só se começou depois de o lado estar pronto. */
  async function sessao({ inicio, valor, apps, depoisMs = 0 }) {
    const e = estado();
    if (e?.fase !== 'testando') return;
    const lado = ladoDeAgora(e);
    // A pessoa (ou outro programa) mexeu no valor: é dela, o teste sai sem tocar em nada.
    if (valor !== valorDe(lado, e.antes)) { await terminar(e, 'mudou', { devolver: false }); return; }
    if (inicio <= e.desde || inicio === e.medido) return;
    const lidos = Object.fromEntries(Object.entries(apps).filter(([, ms]) => ms >= 0 && ms <= MAX_ABERTURA_MS));
    if (Object.keys(lidos).length < MIN_APPS) {
      if (e.vazias + 1 >= MAX_VAZIAS) await terminar(e, 'sem-dados');
      else gravar({ ...e, medido: inicio, vazias: e.vazias + 1 });
      return;
    }
    const seguinte = { ...e, medido: inicio, par: { ...e.par, medidas: { ...e.par.medidas, [lado]: lidos } } };
    if (depoisMs > 0) seguinte.depois = { ...e.depois, [lado]: [...e.depois[lado], depoisMs] };
    if (Object.keys(seguinte.par.medidas).length < 2) { await preparar(seguinte); return; }
    const d = ganhoDoPar(seguinte.par.medidas);
    if (d !== null) {
      Ab.somar(seguinte.ab, { d });
      const { com, sem } = seguinte.par.medidas;
      seguinte.ganhos = [...e.ganhos, mediana(Object.keys(com).filter((nome) => sem[nome] !== undefined).map((nome) => sem[nome] - com[nome]))];
      seguinte.vazias = 0;
    } else seguinte.vazias = e.vazias + 1; // os programas mudaram no meio do par
    seguinte.par = novoPar();
    const veredito = vereditoDe(seguinte);
    if (veredito !== 'medindo') await terminar(seguinte, veredito);
    else if (seguinte.vazias >= MAX_VAZIAS) await terminar(seguinte, 'sem-dados');
    else await preparar(seguinte);
  }
  async function parar() {
    const e = estado();
    if (e?.fase === 'testando') await terminar(e, 'parado');
  }
  /** O que a tela mostra. */
  const publico = () => {
    const e = estado();
    if (!e) return null;
    if (e.fase === 'testando') return { fase: e.fase, pares: e.ganhos.length, logins: e.ganhos.length * 2 + Object.keys(e.par.medidas).length, maxPares: MAX_PARES };
    return { fase: e.fase, veredito: e.veredito, pares: e.pares, ganhoMs: e.ganhos.length ? Math.round(mediana(e.ganhos)) : null };
  };
  return { comecar, sessao, parar, publico, testando: () => estado()?.fase === 'testando' };
}

module.exports = { MAX_PARES, SEM_ESPERA, cabeNoPc, createInicioAb, ganhoDoPar };
