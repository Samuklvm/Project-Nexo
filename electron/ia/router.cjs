/*
 * Roteador Contextual Bandit em tempo real (itens 36, 37, 38 e 40, fatia 17.5).
 *
 *  - Cada par provedor|modelo é um "braço". Para cada intenção (intent-classifier), o roteador guarda acertos e erros
 *    (distribuição Beta) e usa a taxa de sucesso otimista de cada braço (média + bônus de exploração, estilo UCB, sem
 *    sorteio: a mesma situação dá a mesma escolha): quem vai bem é escolhido mais, mas um modelo pouco testado ainda
 *    ganha chances. Esquece devagar (0,98 por resposta), para
 *    acompanhar modelos que pioram ou melhoram.
 *  - Nota = (sucesso otimista)² × especialidade no eixo da intenção (profiler) × velocidade (pesada pela pressa da
 *    intenção: Jarvis quer < 150 ms; reflexão não tem pressa) × cota (quota-guard) × anel de privacidade.
 *  - Troca entre etapas (37): cada etapa da mesma tarefa chega com a própria intenção (passo de ferramenta = jarvis,
 *    causa raiz = reflexao, imagem = visao…), então cada uma pode ir para um modelo diferente.
 *  - Anel de privacidade (38): provedores Zero-Treino (não treinam com o que é enviado) na frente; os Com-Treino levam
 *    um desconto e, quando vão, o texto passa pelo redator DUAS vezes e nenhum vestígio do nome de usuário sobra
 *    (<usuário>). Com privado: true, os Com-Treino nem entram.
 *  - Piso de max_tokens (40): modelos que pensam (<think>) recebem de 2.048 a 8.192 tokens, senão o pensamento come a
 *    resposta inteira e ela volta vazia.
 */
const { perfilEstatico } = require('./profiler.cjs');
const { EIXO } = require('./intent-classifier.cjs');

const ESQUECE = 0.98;
const TETO = 50; // acertos+erros guardados por braço e intenção (o resto já foi esquecido)
const PISO_THINK = 2048;
const TETO_THINK = 8192;
const DESCONTO_COM_TREINO = 0.85;

/** Taxa de sucesso otimista do braço (média da Beta + bônus de exploração, estilo UCB): pouco testado ganha chance. */
const otimista = (b) => b.a / (b.a + b.b) + 0.3 * Math.sqrt(1 / (b.a + b.b));

/** O anel do provedor. */
const anelDe = (provedor) => (provedor && provedor.trains ? 'com-treino' : 'zero-treino');

/** Redator duplo para o anel Com-Treino: duas passadas e nenhum vestígio do nome de usuário. */
function scrubDuplo(redact, user = '') {
  const nome = String(user || '').trim();
  const resto = nome.length > 2 ? new RegExp(nome.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi') : null;
  return (texto) => {
    let t = redact(redact(String(texto ?? '')));
    if (resto) t = t.replace(resto, '<usuário>');
    return t;
  };
}

/** Modelo que pensa antes de responder (<think>)? */
const pensa = (id) => /(^|[/:-])(r1|qwq)\b|think|reason|deepseek-r|nemotron.*ultra|magistral/i.test(String(id || ''));
/** O max_tokens do pedido, com o piso para quem pensa. */
function tokensPara(id, pedido) {
  const n = Math.max(16, Math.round(Number(pedido) || 400));
  if (!pensa(id)) return n;
  return Math.min(TETO_THINK, Math.max(PISO_THINK, n));
}

function createRouter({ profiler, health = null, quota = null, now = Date.now, estado = {} } = {}) {
  const bandit = estado && typeof estado.bandit === 'object' ? JSON.parse(JSON.stringify(estado.bandit)) : {};
  let ultima = estado && estado.ultima ? { ...estado.ultima } : null;
  const braco = (intencao, k) => {
    bandit[intencao] = bandit[intencao] || {};
    bandit[intencao][k] = bandit[intencao][k] || { a: 1, b: 1 };
    return bandit[intencao][k];
  };

  /**
   * ordenar(candidatos, { intencao, fundo, privado }) -> candidatos com { score, motivo }, do melhor para o pior.
   * candidato: { provedor: { id, name, trains }, modelo: { id, name, ... } }. Bloqueados (cota, privacidade) saem.
   */
  function ordenar(candidatos, { intencao = 'chat', fundo = false, privado = false } = {}) {
    const alvo = EIXO[intencao] || EIXO.chat;
    const out = [];
    for (const [idx, c] of (candidatos || []).entries()) {
      const pid = c.provedor.id;
      const mid = c.modelo.id;
      const anel = anelDe(c.provedor);
      if (privado && anel === 'com-treino') continue;
      if (quota && !quota.pode(pid, mid, { fundo })) continue;
      const perfil = profiler ? profiler.perfil(pid, c.modelo) : perfilEstatico(c.modelo);
      const b = braco(intencao, `${pid}|${mid}`);
      const sucesso = otimista(b);
      const esp = perfil[alvo.eixo];
      const vel = perfil.velocidade;
      const frac = quota ? quota.fracDe(pid, mid) : null;
      const cotaF = frac === null ? 1 : 0.5 + 0.5 * Math.min(1, frac / 0.3);
      const anelF = anel === 'zero-treino' ? 1 : DESCONTO_COM_TREINO;
      const prior = 1 / (1 + 0.15 * idx); // a ordem que chegou (o ranking do catálogo) ainda conta
      const score = prior * sucesso ** 2 * (0.25 + esp) * ((1 - alvo.pressa) + alvo.pressa * vel) * cotaF * anelF;
      const s = health ? health.ler(pid, mid) : null;
      out.push({
        ...c, score: Math.round(score * 1e4) / 1e4,
        motivo: { intencao, eixo: alvo.eixo, especialidade: esp, velocidade: vel, sucesso: Math.round((b.a / (b.a + b.b)) * 100) / 100, ttftMs: s && Number.isFinite(s.ttft) ? Math.round(s.ttft) : null, cota: frac, anel }
      });
    }
    out.sort((x, y) => y.score - x.score);
    if (out[0]) ultima = { at: now(), provedor: out[0].provedor.id, modelo: out[0].modelo.id, ...out[0].motivo };
    return out;
  }

  /** Resultado de uma tentativa. ok: respondeu (para o Jarvis, também precisa ser rápido). */
  function recompensar(intencao, provedor, modelo, ok, ttftMs = null) {
    const b = braco(intencao, `${provedor}|${modelo}`);
    b.a *= ESQUECE;
    b.b *= ESQUECE;
    const rapido = !(intencao === 'jarvis' && Number.isFinite(ttftMs) && ttftMs > 2500);
    if (ok && rapido) b.a += 1; else b.b += 1;
    const soma = b.a + b.b;
    if (soma > TETO) { b.a = (b.a / soma) * TETO; b.b = (b.b / soma) * TETO; }
    b.a = Math.max(1, Math.round(b.a * 1000) / 1000);
    b.b = Math.max(1, Math.round(b.b * 1000) / 1000);
  }

  const snapshot = () => ({ bandit, ultima });
  return { ordenar, recompensar, ultimaEscolha: () => ultima, snapshot };
}

module.exports = { createRouter, scrubDuplo, anelDe, tokensPara, pensa, otimista, PISO_THINK, TETO_THINK };
