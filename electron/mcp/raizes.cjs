/*
 * As raízes do servidor de arquivos (v0.11.19, fatia 19.3, item 29): as únicas pastas que a IA pode ler. São montadas uma
 * vez na abertura do app, conferidas e congeladas. Nenhuma mensagem muda essa lista: nem a IA, nem outro servidor, nem o
 * aviso "roots/list_changed" do protocolo (o servidor de arquivos nunca pergunta as raízes a ninguém).
 *
 * criarRaizes(pecas, [{ id, titulo, pasta, extensoes }]) -> { lista(), resolver(id, relativo) }
 *
 * Um caminho só vale se, depois de seguir todos os atalhos e junções, continuar dentro da raiz e com a extensão dela.
 */
'use strict';

const ID = /^[a-z][a-z0-9-]{1,29}$/;
const EXTENSAO = /^\.[a-z0-9]{1,8}$/;
// Nome de arquivo que costuma guardar credencial: fica de fora mesmo dentro de uma raiz.
const SENSIVEL = /credential|secret|senha|passw|token|cookie|login|private|chave|\.env\b|\bkeys?\b/i;
const DISPOSITIVO = /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i;
const RELATIVO_MAX = 260;

/** Um pedaço de caminho que não esconde nada: sem subir de pasta, sem fluxo alternativo, sem nome de dispositivo. */
const pedacoOk = (p) => Boolean(p) && p !== '.' && p !== '..' && !p.includes(':') && !DISPOSITIVO.test(p) && !/[. ]$/.test(p);
const temControle = (v) => [...v].some((c) => c.codePointAt(0) < 32);

function relativoOk(relativo) {
  if (typeof relativo !== 'string' || !relativo || relativo.length > RELATIVO_MAX || temControle(relativo)) return false;
  return relativo.split(/[\\/]/).every(pedacoOk); // caminho absoluto e de rede começam com um pedaço vazio
}

function criarRaizes({ fs, path, platform = process.platform, home = '' }, pedidas) {
  const igualar = (p) => (platform === 'win32' ? p.toLowerCase() : p);
  const dentroDe = (pasta, arquivo) => igualar(arquivo).startsWith(igualar(pasta.endsWith(path.sep) ? pasta : pasta + path.sep));
  const recusa = (motivo) => Object.assign(new Error(motivo), { code: 'FORA_DA_RAIZ' });

  function conferir({ id, titulo, pasta, extensoes }) {
    if (!ID.test(id)) throw new Error(`raiz com nome inválido: ${id}`);
    if (!Array.isArray(extensoes) || !extensoes.length || !extensoes.every((e) => EXTENSAO.test(e))) throw new Error(`a raiz ${id} precisa dizer quais extensões aceita`);
    if (typeof pasta !== 'string' || !path.isAbsolute(pasta) || /^[\\/]{2}/.test(pasta)) throw new Error(`a raiz ${id} precisa ser uma pasta deste PC`);
    let real;
    try { real = fs.realpathSync(pasta); if (!fs.statSync(real).isDirectory()) return null; } catch { return null; } // pasta que este PC não tem
    if (real === path.parse(real).root) throw new Error(`a raiz ${id} não pode ser o disco inteiro`);
    if (home && (igualar(real) === igualar(home) || dentroDe(real, home))) throw new Error(`a raiz ${id} não pode conter a pasta pessoal`);
    return Object.freeze({ id, titulo: String(titulo || id), real, extensoes: Object.freeze([...extensoes]) });
  }

  const raizes = new Map();
  for (const pedida of pedidas) {
    if (raizes.has(pedida.id)) throw new Error(`raiz repetida: ${pedida.id}`);
    const raiz = conferir(pedida);
    if (raiz) raizes.set(raiz.id, raiz);
  }
  const lista = Object.freeze([...raizes.values()].map(({ id, titulo, extensoes }) => Object.freeze({ id, titulo, extensoes }))); // o caminho não sai daqui

  const aceita = (raiz, nome) => raiz.extensoes.includes(path.extname(nome).toLowerCase()) && !SENSIVEL.test(nome);

  /** -> { raiz, real } de um arquivo dentro da raiz. Lança com code 'FORA_DA_RAIZ' em qualquer outra coisa. */
  function resolver(id, relativo) {
    const raiz = raizes.get(id);
    if (!raiz) throw recusa(`Essa pasta não está liberada. As que estão: ${lista.map((r) => r.id).join(', ') || 'nenhuma'}.`);
    if (!relativoOk(relativo)) throw recusa('O caminho precisa ficar dentro da pasta liberada.');
    let real;
    try { real = fs.realpathSync(path.join(raiz.real, ...relativo.split(/[\\/]/))); } catch { throw recusa('Esse arquivo não existe na pasta liberada.'); }
    if (!dentroDe(raiz.real, real)) throw recusa('Esse arquivo é um atalho para fora da pasta liberada.');
    if (!aceita(raiz, path.basename(real))) throw recusa('Esse tipo de arquivo não é aberto.');
    return { raiz, real };
  }

  return Object.freeze({ aceita: (id, nome) => raizes.has(id) && aceita(raizes.get(id), nome), lista: () => lista, pastaDe: (id) => raizes.get(id)?.real || null, resolver });
}

module.exports = { criarRaizes, relativoOk };
