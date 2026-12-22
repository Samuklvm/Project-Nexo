/*
 * nexo-coop-automation (v0.11.19, fatia 19.3, item 30): o CONTRATO de quem um dia vai ler e mexer em janelas de outros
 * programas. Quatro caminhos: UIA (Windows), AT-SPI2 (Linux), CDP (programas feitos com Chromium) e WGC (a imagem de uma
 * janela). Os adaptadores chegam nas versões 0.11.23 e 0.11.24; até lá o servidor só responde o que falta.
 *
 * As regras já valem, para o adaptador nascer dentro delas:
 *  - com um jogo na frente, ou sem saber se é jogo, nada roda (anti-cheat);
 *  - a ferramenta só aparece na lista quando existe um adaptador que a faz;
 *  - ler é leitura de texto de fora; clicar e escrever são destrutivas: sempre esperam a pessoa.
 *
 * Um adaptador: { id: 'uia' | 'atspi' | 'cdp' | 'wgc', disponivel() , ler?(alvo), clicar?(alvo), escrever?(alvo, texto) }
 */
'use strict';

const CAMINHOS = Object.freeze({ uia: 'Janelas do Windows (UI Automation)', atspi: 'Janelas do Linux (AT-SPI2)', cdp: 'Programas feitos com Chromium (CDP)', wgc: 'Imagem de uma janela (Windows Graphics Capture)' });
const LER = Object.freeze({ readOnlyHint: true, destructiveHint: false, openWorldHint: true });
const MEXER = Object.freeze({ readOnlyHint: false, destructiveHint: true, openWorldHint: true });
const ALVO = { type: 'string', maxLength: 200 };
const ACOES = Object.freeze({
  ler: ['Lê o texto e os botões de uma janela aberta.', { properties: { alvo: ALVO }, required: ['alvo'] }, LER, (a, x) => a.ler(x.alvo)],
  clicar: ['Clica num botão de uma janela aberta.', { properties: { alvo: ALVO }, required: ['alvo'] }, MEXER, (a, x) => a.clicar(x.alvo)],
  escrever: ['Escreve num campo de uma janela aberta.', { properties: { alvo: ALVO, texto: { type: 'string', maxLength: 500 } }, required: ['alvo', 'texto'] }, MEXER, (a, x) => a.escrever(x.alvo, x.texto)]
});

/** jogo(): true, false ou null (não deu para saber). */
function criarAutomacao({ adaptadores = [], jogo = async () => null }) {
  const lista = adaptadores.filter((a) => a && Object.hasOwn(CAMINHOS, a.id));
  const pronto = (a) => { try { return a.disponivel() === true; } catch { return false; } };
  async function rodar(acao, args) {
    const emJogo = await Promise.resolve().then(jogo).catch(() => null);
    if (emJogo !== false) return { erro: emJogo ? 'Tem um jogo na frente: o Nexo não toca em janelas durante um jogo.' : 'Não deu para saber se há um jogo na frente, então o Nexo não toca em janelas.' };
    const adaptador = lista.find((a) => typeof a[acao] === 'function' && pronto(a));
    return adaptador ? ACOES[acao][3](adaptador, args) : { erro: 'Nenhum caminho para isso está disponível neste PC.' };
  }
  return {
    nome: 'automacao', titulo: 'Janelas de outros programas',
    ferramentas: [
      {
        nome: 'estado', descricao: 'Diz quais caminhos para ler janelas de outros programas existem neste PC.', params: { properties: {} }, anotacoes: { ...LER, openWorldHint: false }, palavras: 'janela tela clicar automacao programa',
        rodar: async () => ({ caminhos: Object.entries(CAMINHOS).map(([id, nome]) => ({ id, nome, disponivel: lista.some((a) => a.id === id && pronto(a)) })), foraDeJogos: true })
      },
      ...Object.entries(ACOES).filter(([acao]) => lista.some((a) => typeof a[acao] === 'function'))
        .map(([acao, [descricao, params, anotacoes]]) => ({ nome: acao, descricao, params, anotacoes, palavras: 'janela tela botao campo', rodar: (args) => rodar(acao, args) }))
    ]
  };
}

module.exports = { ACOES, CAMINHOS, criarAutomacao };
