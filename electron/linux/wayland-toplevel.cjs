/*
 * A janela da frente no Wayland (v0.11.20, item 51). No X11 qualquer programa pergunta ao servidor qual é; no Wayland só
 * o compositor sabe, e ele conta por dois protocolos de extensão:
 *
 *  - wlr-foreign-toplevel-management-unstable-v1 (Sway, Hyprland, labwc, river, niri, Wayfire): diz qual está ativa e
 *    qual está em tela cheia.
 *  - ext-foreign-toplevel-list-v1: só a lista de janelas abertas. Com uma janela só, é ela; com mais de uma, "não sei".
 *
 * GNOME e KDE não oferecem o primeiro a programas comuns: ali continua valendo o xprop (electron/linux.cjs), que
 * enxerga os jogos pelo XWayland.
 *
 * É um cliente mínimo do protocolo, direto no soquete do Wayland: não abre programa, não cria janela e só escuta.
 *
 * createWaylandToplevel({ env, conectar, now, setTimer }) →
 *   .naFrente()  → Promise de { appId, titulo, telaCheia }, null (nenhuma janela na frente) ou undefined ("não sei")
 *   .fechar()
 */
'use strict';

const net = require('node:net');
const path = require('node:path').posix; // só roda no Linux: a barra é sempre esta

const WLR = 'zwlr_foreign_toplevel_manager_v1';
const EXT = 'ext_foreign_toplevel_list_v1';
const VERSAO = Object.freeze({ [WLR]: 3, [EXT]: 1 });
const ATIVA = 2;
const TELA_CHEIA = 3;
const TELA = 1; // o wl_display é sempre o objeto 1
const MAIOR = 65536; // o tamanho cabe em 16 bits: mais do que isso é um fluxo estragado
const ABRIR_MS = 3000;
const DE_NOVO_MS = 60000;

/* ---------- o protocolo no fio: inteiros de 32 bits na ordem da máquina (x64 e arm64: a menor ponta primeiro) ---------- */
const alinhar = (n) => (n + 3) & ~3;
const inteiro = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
function texto(valor) {
  const bytes = Buffer.from(`${valor}\0`, 'utf8');
  return Buffer.concat([inteiro(bytes.length), bytes, Buffer.alloc(alinhar(bytes.length) - bytes.length)]);
}
function pedido(objeto, codigo, ...partes) {
  const corpo = Buffer.concat(partes);
  return Buffer.concat([inteiro(objeto), inteiro((((8 + corpo.length) << 16) | codigo) >>> 0), corpo]);
}
/** Lê os argumentos de um evento, um por um. */
function leitor(corpo) {
  let em = 0;
  const numero = () => { const v = corpo.readUInt32LE(em); em += 4; return v; };
  const bloco = () => { const n = numero(); const b = corpo.subarray(em, em + n); em += alinhar(n); return b; };
  return { numero, texto: () => bloco().toString('utf8').split('\0', 1)[0], lista: () => { const b = bloco(); return Array.from({ length: b.length >> 2 }, (_, i) => b.readUInt32LE(i * 4)); } };
}
/** Separa as mensagens inteiras de um pedaço do fluxo; o que sobrou espera o próximo. */
function separar(bytes) {
  const mensagens = [];
  let em = 0;
  while (bytes.length - em >= 8) {
    const cabeca = bytes.readUInt32LE(em + 4);
    const tamanho = cabeca >>> 16;
    if (tamanho < 8) throw new Error('EPROTO'); // tamanho impossível: o fluxo se perdeu
    if (bytes.length - em < tamanho) break;
    mensagens.push({ objeto: bytes.readUInt32LE(em), codigo: cabeca & 0xffff, corpo: bytes.subarray(em + 8, em + tamanho) });
    em += tamanho;
  }
  return { mensagens, resto: bytes.subarray(em) };
}

/** Onde fica o soquete do Wayland desta sessão; null fora do Wayland. */
function soqueteDoWayland(env) {
  const nome = env.WAYLAND_DISPLAY;
  if (!nome) return null;
  if (path.isAbsolute(nome)) return nome;
  return env.XDG_RUNTIME_DIR ? path.join(env.XDG_RUNTIME_DIR, nome) : null;
}

/* ---------- a conversa com o compositor ---------- */
function abrirConversa(soquete, aoAcabar) {
  const janelas = new Map(); // só as prontas: o compositor manda os dados soltos e um "pronto" no fim
  const nascendo = new Map();
  let modo = null;
  let gerente = 0;
  let proximo = 2;
  let resto = Buffer.alloc(0);
  let pronta;
  const abriu = new Promise((r) => { pronta = r; });
  const novo = () => { proximo += 1; return proximo - 1; };
  const enviar = (...args) => soquete.write(pedido(...args));
  const voltas = new Map(); // wl_callback → o que fazer quando o compositor alcançar este ponto

  function acabar() {
    if (!aoAcabar) return;
    const avisar = aoAcabar;
    aoAcabar = null;
    soquete.destroy();
    pronta(false);
    avisar();
  }
  function sincronizar(depois) { const id = novo(); voltas.set(id, depois); enviar(TELA, 0, inteiro(id)); }

  const ofertas = new Map();
  const registro = novo();
  function escolher() {
    modo = [WLR, EXT].find((nome) => ofertas.has(nome)) || null;
    if (!modo) { acabar(); return; }
    const oferta = ofertas.get(modo);
    gerente = novo();
    enviar(registro, 0, inteiro(oferta.nome), texto(modo), inteiro(Math.min(oferta.versao, VERSAO[modo])), inteiro(gerente));
    sincronizar(() => pronta(true));
  }

  /** Eventos de uma janela. Nos dois protocolos os mesmos assuntos têm números diferentes. */
  function daJanela(id, codigo, l) {
    const j = nascendo.get(id);
    const assunto = modo === WLR ? ['titulo', 'app', null, null, 'estado', 'pronto', 'fechou'][codigo] : ['fechou', 'pronto', 'titulo', 'app'][codigo];
    if (assunto === 'titulo') j.titulo = l.texto().slice(0, 200);
    if (assunto === 'app') j.appId = l.texto().slice(0, 120);
    if (assunto === 'estado') { const e = l.lista(); j.ativa = e.includes(ATIVA); j.telaCheia = e.includes(TELA_CHEIA); }
    if (assunto === 'pronto') janelas.set(id, { ...j });
    if (assunto === 'fechou') { janelas.delete(id); nascendo.delete(id); enviar(id, modo === WLR ? 7 : 0); }
  }
  function chegou({ objeto, codigo, corpo }) {
    const l = leitor(corpo);
    if (objeto === TELA) { if (codigo === 0) acabar(); return; } // 0 = erro: o compositor já desligou a conversa
    if (objeto === registro) {
      if (codigo !== 0) return;
      const nome = l.numero();
      const interfaceDele = l.texto();
      if (interfaceDele in VERSAO) ofertas.set(interfaceDele, { nome, versao: l.numero() });
      return;
    }
    const volta = voltas.get(objeto);
    if (volta) { voltas.delete(objeto); volta(); return; }
    if (objeto === gerente) {
      if (codigo === 0) nascendo.set(l.numero(), { appId: '', titulo: '', ativa: false, telaCheia: false });
      else acabar(); // o compositor encerrou o serviço
      return;
    }
    if (nascendo.has(objeto)) daJanela(objeto, codigo, l);
  }

  soquete.on('connect', () => { enviar(TELA, 1, inteiro(registro)); sincronizar(escolher); });
  soquete.on('data', (pedaco) => {
    try {
      const lido = separar(resto.length ? Buffer.concat([resto, pedaco]) : pedaco);
      resto = Buffer.from(lido.resto);
      if (resto.length > MAIOR) throw new Error('mensagem do Wayland grande demais');
      for (const m of lido.mensagens) if (aoAcabar) chegou(m);
    } catch { acabar(); }
  });
  soquete.on('error', acabar);
  soquete.on('close', acabar);
  soquete.unref?.();

  function naFrente() {
    const todas = [...janelas.values()];
    const dela = ({ appId, titulo, telaCheia }) => ({ appId, titulo, telaCheia: modo === WLR ? telaCheia : null });
    if (modo === WLR) { const ativa = todas.find((j) => j.ativa); return ativa ? dela(ativa) : null; }
    if (todas.length > 1) return undefined;
    return todas.length ? dela(todas[0]) : null;
  }
  return { abriu, naFrente, acabar };
}

function createWaylandToplevel({ env = process.env, conectar = (alvo) => net.createConnection(alvo), now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  const alvo = soqueteDoWayland(env);
  let conversa = null;
  let falhouEm = -Infinity;

  function abrir() {
    if (!alvo || now() - falhouEm < DE_NOVO_MS) return null;
    const nova = abrirConversa(conectar(alvo), () => { if (conversa === nova) { conversa = null; falhouEm = now(); } });
    const prazo = setTimer(nova.acabar, ABRIR_MS); // um compositor travado não pode segurar quem perguntou
    void nova.abriu.then(() => clearTimer(prazo));
    return nova;
  }
  async function naFrente() {
    conversa ||= abrir();
    const esta = conversa;
    return esta && await esta.abriu ? esta.naFrente() : undefined;
  }
  return { naFrente, fechar: () => conversa?.acabar(), disponivel: () => alvo !== null };
}

module.exports = { createWaylandToplevel, soqueteDoWayland, separar, pedido, inteiro, texto };
