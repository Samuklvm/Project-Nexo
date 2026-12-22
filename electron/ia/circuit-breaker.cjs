/*
 * Disjuntor de provedores de IA (fatia 18.5): um provedor fora do ar não faz cada pergunta esperar por ele.
 *
 *  - Conta só falha de infraestrutura: sem resposta, conexão cortada ou erro 5xx. Um 4xx (limite, chave, modelo) prova
 *    que o servidor está de pé; quem cuida dele é a guarda de cota (quota-guard.cjs).
 *  - LIMITE falhas seguidas abrem o disjuntor por 30 s. Passado o tempo, a próxima pergunta testa de novo: se falhar, a
 *    espera dobra (até 10 min); se responder, volta ao normal.
 *  - Aberto quer dizer "por último", nunca "proibido": se ninguém mais responder, a fila ainda tenta o provedor
 *    (perguntar.cjs). Sem internet, por exemplo, todos abrem, e a primeira pergunta depois que ela volta funciona.
 * Só memória: fechar o app zera.
 */
const LIMITE = 3;
const BASE_MS = 30000;
const TETO_MS = 600000;

function createCircuitBreaker({ now = Date.now, limite = LIMITE, baseMs = BASE_MS, tetoMs = TETO_MS } = {}) {
  const casos = new Map(); // provedor -> { seguidas, vezes, ate }

  const pode = (id) => !((casos.get(id)?.ate || 0) > now());
  const normalizar = (id) => { casos.delete(id); };

  /** Depois de cada tentativa: r = { ok, status } do streamChat. */
  function registrar(id, r) {
    const st = Number(r && r.status) || 0;
    if ((r && r.ok) || (st >= 400 && st < 500)) { normalizar(id); return; }
    const c = casos.get(id) || { seguidas: 0, vezes: 0, ate: 0 };
    c.seguidas += 1;
    if (c.seguidas >= limite) {
      c.ate = now() + Math.min(tetoMs, baseMs * 2 ** c.vezes);
      c.vezes += 1;
      c.seguidas = limite - 1; // a tentativa depois da espera decide sozinha
    }
    casos.set(id, c);
  }
  const estado = () => Object.fromEntries([...casos].filter(([, c]) => c.ate > now()).map(([id, c]) => [id, c.ate]));
  return { pode, registrar, normalizar, estado };
}

module.exports = { createCircuitBreaker, LIMITE, BASE_MS, TETO_MS };
