/*
 * Classificador local de intenção (item 35, fatia 17.5): < 2 ms, zero API, nada sai do PC.
 *
 * Cada pedido vira uma intenção: jarvis (mandar o Nexo fazer algo), diagnostico (o PC com problema), visao (imagem),
 * codigo, reflexao (causa raiz, hipóteses: o Cortex pensando), resumo ou chat (o resto). Regras de palavra com peso,
 * sem acento e em minúsculas; a origem do pedido (Cortex, passo de ferramenta) e uma imagem anexada dão o empurrão.
 * O roteador usa a intenção para pesar especialidade × velocidade.
 */
const INTENCOES = ['jarvis', 'diagnostico', 'visao', 'codigo', 'reflexao', 'resumo', 'chat'];

/** O eixo do perfilador que mais pesa em cada intenção, e quanto a velocidade (TTFT) importa nela (0 a 1). */
const EIXO = Object.freeze({
  jarvis: { eixo: 'ferramentas', pressa: 0.9 },
  diagnostico: { eixo: 'raciocinio', pressa: 0.4 },
  visao: { eixo: 'visaoContexto', pressa: 0.3 },
  codigo: { eixo: 'codigo', pressa: 0.3 },
  reflexao: { eixo: 'raciocinio', pressa: 0.1 },
  resumo: { eixo: 'visaoContexto', pressa: 0.5 },
  chat: { eixo: 'raciocinio', pressa: 0.4 }
});

// [regex, peso]. O texto chega sem acento e em minúsculas.
const REGRAS = {
  jarvis: [
    [/^(abre|abra|abrir|fecha|feche|fechar|liga|ligue|desliga|desligue|ativa|ative|desativa|aumenta|aumente|diminui|diminua|executa|execute|roda|rode|inicia|inicie|limpa|limpe|otimiza|otimize|instala|instale|atualiza|atualize|muda|mude|coloca|coloque|pare|reinicia)\b/, 3],
    [/\b(abre|abra|fecha|feche|liga|ligue|desliga|desligue|roda|rode|executa|limpa|limpe|otimiza|instala|atualiza)\b/, 1.5],
    [/\b(pra mim|por favor faz|faz isso|agora mesmo|o nexo|modo jogo|modo foco)\b/, 1]
  ],
  diagnostico: [
    [/\b(lento|lenta|travando|trava|travou|congela|engasga|stutter|fps|temperatura|esquentando|quente|tela azul|bsod|crash|crashou|fecha sozinho|reinicia sozinho|driver|erro|lag|ping|gargalo|vram|uso de cpu|100%)\b/, 2],
    [/\b(por que (o|a|meu|minha) (pc|jogo|computador|notebook)|o que (esta|ta) (acontecendo|errado))\b/, 2]
  ],
  visao: [
    [/\b(imagem|print|screenshot|captura de tela|foto|nessa tela|na imagem|olha isso)\b/, 2.5]
  ],
  codigo: [
    [/```|\b(function|const |def |class |import |#include|powershell|script|regex|codigo|bug no codigo|stack trace|json|yaml|bash|cmd\.exe|python|javascript)\b/, 2.5]
  ],
  reflexao: [
    [/\b(causa raiz|hipotese|hipoteses|investiga|investigue|pense|reflita|analise profunda|por que isso acontece|o que explica|compare as evidencias)\b/, 2.5]
  ],
  resumo: [
    [/\b(resuma|resume|resumo|tl;?dr|em poucas palavras|em uma frase|sintetize|me da um resumo)\b/, 3]
  ]
};

const semAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * classificar(texto, { imagem?, origem? }) -> { intencao, confianca (0..1), eixo, pressa, pontos }
 * origem: 'cortex' (pensamento em repouso: reflexão), 'ferramenta' (passo de ferramenta do Jarvis), 'conversa'.
 */
function classificar(texto, { imagem = false, origem = 'conversa' } = {}) {
  const t = semAcento(texto).slice(0, 2000);
  const pontos = Object.fromEntries(INTENCOES.map((i) => [i, 0]));
  for (const [intencao, regras] of Object.entries(REGRAS)) {
    for (const [re, peso] of regras) if (re.test(t)) pontos[intencao] += peso;
  }
  if (imagem) pontos.visao += 4;
  if (origem === 'cortex') pontos.reflexao += 2;
  if (origem === 'ferramenta') pontos.jarvis += 3;
  if (t.length > 1500 && pontos.resumo === 0) pontos.resumo += 0.5; // texto longo colado costuma pedir resumo
  let melhor = 'chat';
  let max = 0;
  let total = 0;
  for (const i of INTENCOES) {
    total += pontos[i];
    if (pontos[i] > max) { max = pontos[i]; melhor = i; }
  }
  const confianca = max > 0 ? Math.round((max / total) * Math.min(1, max / 3) * 100) / 100 : 0.2;
  return { intencao: melhor, confianca, ...EIXO[melhor], pontos };
}

module.exports = { classificar, INTENCOES, EIXO };
