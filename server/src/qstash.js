/*
 * Entrega com nova tentativa pelo QStash (0.11.19, item 53), opcional: segredo QSTASH_TOKEN e, se a conta for de outra
 * região, QSTASH_URL. Hoje só os alertas do criador (trava do canário, kill switch) passam por aqui: eles saíam numa
 * tentativa só, e um Discord fora do ar naquele segundo engolia o aviso. O plano grátis dá 1.000 mensagens por dia, e
 * cada tentativa conta como uma.
 *
 * entregar(env, url, corpo) → true se o QStash ficou com a mensagem; false se quem chama deve mandar direto.
 */
const BASE = 'https://qstash-eu-central-1.upstash.io'; // a região padrão da conta
const REGIAO = /^https:\/\/qstash(?:-[a-z0-9-]{1,40})?\.upstash\.io$/;
const TENTATIVAS = 3;

export function createQstash({ fetchImpl }) {
  async function entregar(env, url, corpo) {
    const token = String(env.QSTASH_TOKEN || '').trim();
    if (!token) return false;
    const base = String(env.QSTASH_URL || BASE).trim().replace(/\/$/, '');
    if (!REGIAO.test(base)) return false;
    try {
      const response = await fetchImpl(`${base}/v2/publish/${url}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'upstash-retries': String(TENTATIVAS) },
        body: JSON.stringify(corpo),
        signal: AbortSignal.timeout(5000)
      });
      return response.ok;
    } catch { return false; }
  }
  return { entregar };
}
