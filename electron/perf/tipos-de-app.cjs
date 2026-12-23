/*
 * O tipo do programa que está na frente (v0.11.21, item 9), pelo nome dele, e o que muda com isso:
 *
 *   'criacao'  edição, 3D e som: o mesmo cuidado do jogo aberto (fundo leve e energia), sem mexer nos núcleos
 *   'chamada'  reunião e conversa por voz: o Nexo não começa medição nenhuma, porque a pessoa está falando
 *
 * Um programa de criação entra depois de 15 s na frente e sai quando fecha ou passa 10 min sem aparecer: uma exportação
 * continua no fundo enquanto a pessoa abre outra coisa.
 *
 * createPorTipo({ ligado, vivo, comecou, terminou, agora }) → { ver(janela), ronda(), esquecer(), parar(), naFrente() }
 *   esquecer() → um jogo abriu, e ele cuida do PC daqui em diante; parar() → devolve tudo agora
 */
const ENTRA_MS = 15000;
const SAI_MS = 10 * 60000;
const VALE_MS = 60000; // a janela da frente é repetida a cada 30 s

const CRIACAO = [
  [/^resolve$/, 'DaVinci Resolve'], [/^adobe premiere pro/, 'Premiere Pro'], [/^afterfx/, 'After Effects'], [/^adobe media encoder/, 'Media Encoder'],
  [/^photoshop$/, 'Photoshop'], [/^illustrator$/, 'Illustrator'], [/^lightroom$/, 'Lightroom'], [/^adobe audition/, 'Audition'], [/^vegas\d*$/, 'VEGAS Pro'], [/^capcut$/, 'CapCut'],
  [/^kdenlive$/, 'Kdenlive'], [/^shotcut$/, 'Shotcut'], [/^handbrake$|^ghb$/, 'HandBrake'], [/^blender$/, 'Blender'], [/^cinema 4d$/, 'Cinema 4D'],
  [/^maya$/, 'Maya'], [/^3dsmax$/, '3ds Max'], [/^houdini/, 'Houdini'], [/^zbrush$/, 'ZBrush'], [/^unrealeditor$/, 'Unreal Editor'], [/^unity$/, 'Unity'], [/^godot/, 'Godot'],
  [/^fl(64)?$/, 'FL Studio'], [/^ableton live/, 'Ableton Live'], [/^reaper$/, 'REAPER'], [/^ardour/, 'Ardour'], [/^gimp/, 'GIMP'], [/^krita$/, 'Krita'], [/^inkscape$/, 'Inkscape']
];
const CHAMADA = /^(zoom|ms-teams|teams|teams-for-linux|webex|ciscocollabhost|skype|discord|discordptb|discordcanary|vesktop)$/;

/** → { tipo, nome } ou null. Linux e Windows usam o mesmo nome, sem o ".exe". */
function tipoDoApp(nome) {
  const simples = String(nome || '').toLowerCase().replace(/\.exe$/, '').trim();
  if (CHAMADA.test(simples)) return { tipo: 'chamada', nome: simples };
  const achado = CRIACAO.find(([padrao]) => padrao.test(simples));
  return achado ? { tipo: 'criacao', nome: achado[1] } : null;
}

function createPorTipo({ ligado = () => true, vivo, comecou, terminou, agora = Date.now }) {
  let frente = null; // { tipo, em }
  let candidato = null; // { pid, nome, desde }
  let atual = null; // { pid, visto }

  function entrar() {
    if (!candidato || agora() - candidato.desde < ENTRA_MS || !ligado()) return;
    atual = { pid: candidato.pid, visto: agora() };
    comecou({ pid: candidato.pid, name: candidato.nome, tipo: 'criacao' });
    candidato = null;
  }
  function parar() {
    candidato = null;
    if (!atual) return;
    atual = null;
    terminou();
  }
  return {
    ver(janela) {
      if (!janela?.pid) return;
      const app = tipoDoApp(janela.name);
      frente = { tipo: app?.tipo || null, em: agora() };
      if (atual?.pid === janela.pid) { atual.visto = agora(); candidato = null; return; }
      if (app?.tipo !== 'criacao') { candidato = null; return; }
      if (candidato?.pid !== janela.pid) candidato = { pid: janela.pid, nome: app.nome, desde: agora() };
      entrar();
    },
    ronda() {
      entrar();
      if (atual && (!vivo(atual.pid) || agora() - atual.visto > SAI_MS)) parar();
    },
    esquecer() { atual = null; candidato = null; frente = null; },
    parar,
    naFrente: () => (frente && agora() - frente.em < VALE_MS ? frente.tipo : null)
  };
}

module.exports = { createPorTipo, tipoDoApp, ENTRA_MS, SAI_MS };
