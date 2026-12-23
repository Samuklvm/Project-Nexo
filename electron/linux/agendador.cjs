/*
 * O agendador de jogo do Linux (v0.11.20, item 14, opcional). Do Linux 6.12 em diante dá para trocar, com o PC ligado, quem
 * decide a vez de cada programa no processador (sched_ext). Os da família scx dão a vez antes a quem está na tela.
 *
 * Vale para o PC todo, e só durante o jogo. No modo parcial, os programas comuns passariam NA FRENTE do que está no
 * agendador novo (Documentation/scheduler/sched-ext.rst), o contrário do que um jogo precisa.
 *
 * A pessoa liga e digita a senha uma vez. Ele sai sozinho quando o jogo fecha, se nenhum jogo aparecer em 15 minutos,
 * quando o Nexo fecha ou cai (com-senha.cjs) e, se ele travar, o próprio Linux tira na hora e volta ao normal.
 *
 * createAgendador({ senha, ler, vivo, exe, aoMudar }) → { ligar(), desligar(porque), jogo(pid), temJogo(), estado() }
 */
'use strict';

const { linuxTool } = require('../system-path.cjs');

const PASTA = '/sys/kernel/sched_ext';
/** Em ordem de escolha, com o modo de jogo do scx_loader. */
const PROGRAMAS = Object.freeze([['scx_lavd', ['--performance']], ['scx_bpfland', []], ['scx_flash', []], ['scx_rusty', []]]);
const OLHAR_MS = 3000;
const SENHA_MS = 180000; // a caixa da senha esquecida aberta não liga nada depois
const SEM_JOGO_MS = 90000; // entre fechar um jogo e abrir outro
const ESPERA_JOGO_MS = 15 * 60000;

function createAgendador({ senha, ler, vivo, exe = linuxTool, aoMudar = () => {}, now = Date.now, setTimer = setInterval, clearTimer = clearInterval }) {
  let peca = null;
  let estado = 'desligado'; // desligado · abrindo · ligado
  let motivo = null; // jogo-fechou · sem-jogo · demorou · recusado · sem-permissao · caiu
  let pediram = null;
  let relogio = null;
  let desde = 0;
  let pid = null;
  let vistoEm = null; // última vez com um jogo aberto; null = nenhum desde que ligou

  const mudar = (novo, porque = null) => { estado = novo; motivo = porque; aoMudar(); };
  const doLinux = async (arquivo) => { try { return String(await ler(`${PASTA}/${arquivo}`)).trim(); } catch { return null; } };
  const escolher = () => { for (const [nome, args] of PROGRAMAS) { const programa = exe(nome); if (programa) return { nome, programa, args }; } return null; };
  const temJogo = () => pid !== null && vivo(pid);

  /** sim · sem-suporte (este Linux não tem) · sem-programa · ocupado (outro agendador já está ligado) */
  async function disponivel() {
    const agora = await doLinux('state');
    if (agora === null) return 'sem-suporte';
    if (!escolher()) return 'sem-programa';
    return agora === 'disabled' || peca ? 'sim' : 'ocupado';
  }
  function desligar(porque = null) { if (peca) { pediram = porque; peca.parar(); } }

  async function olhar() {
    const t = now();
    if (estado === 'abrindo') {
      if (await doLinux('state') === 'enabled' && estado === 'abrindo') { desde = now(); mudar('ligado'); } else if (t - desde > SENHA_MS) desligar('demorou');
      return;
    }
    if (temJogo()) { vistoEm = t; return; }
    if (vistoEm === null) { if (t - desde > ESPERA_JOGO_MS) desligar('sem-jogo'); } else if (t - vistoEm > SEM_JOGO_MS) desligar('jogo-fechou');
  }
  async function ligar() {
    if (peca) return 'sim';
    const pode = await disponivel();
    if (pode !== 'sim' || peca) return pode;
    const { programa, args } = escolher();
    const esta = senha.ligar({ programa, args });
    peca = esta;
    [pediram, pid, vistoEm, desde] = [null, null, null, now()];
    mudar('abrindo');
    relogio = setTimer(() => { void olhar(); }, OLHAR_MS);
    relogio?.unref?.();
    void esta.fim.then((fim) => {
      if (peca !== esta) return;
      peca = null;
      clearTimer(relogio);
      mudar('desligado', fim.motivo === 'parado' ? pediram : fim.motivo);
    });
    return 'sim';
  }
  return {
    ligar, desligar, temJogo,
    ligado: () => peca !== null,
    /** Um jogo está na frente. Sem o número do processo, vale a hora em que ele foi visto. */
    jogo(numero = null) { vistoEm = now(); if (Number.isInteger(numero) && numero > 1) pid = numero; },
    estado: async () => ({ disponivel: await disponivel(), programa: escolher()?.nome || null, estado, motivo, temJogo: temJogo() })
  };
}

module.exports = { createAgendador, PROGRAMAS, SEM_JOGO_MS, ESPERA_JOGO_MS, SENHA_MS };
