/*
 * Ler o JSON que uma IA escreveu (0.11.19, item 25): um leitor só, no lugar das três cópias que existiam.
 *
 * Cada provedor devolve do seu jeito: embrulhado em ```json, com uma frase antes, com vírgula sobrando, com True/None do
 * Python, com quebra de linha crua dentro do texto, ou cortado no meio porque acabou o limite de saída. Aqui:
 *  - procurar(texto): acha o primeiro objeto que abre de verdade, mesmo com chaves soltas na conversa antes dele;
 *  - remendar(texto): conserta só o que não muda o sentido (vírgula sobrando, True/False/None, quebra de linha crua);
 *  - fechar(texto): num objeto cortado, volta até o último valor INTEIRO e fecha dali. Meio número e meia frase saem:
 *    um "12" que ia ser "128" é pior do que a falta dele.
 * Quem vai AGIR com o resultado (rodar ferramenta, executar um método) pede inteiro: true e nunca recebe um remontado.
 *
 * Puro: sem disco, sem rede.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoJsonTolerante = factory();
}(typeof self !== 'undefined' ? self : this, () => {
  const MAX_TEXTO = 65536;
  const MAX_INICIOS = 24; // quantas "{" do texto valem uma tentativa
  const MAX_FUNDO = 64; // níveis de aninhamento
  const ESCAPES = { '\n': '\\n', '\r': '\\r', '\t': '\\t' };
  const PYTHON = { True: 'true', False: 'false', None: 'null' };

  const tentar = (s) => { try { return { valor: JSON.parse(s) }; } catch { return null; } };
  const objeto = (r) => Boolean(r && r.valor && typeof r.valor === 'object' && !Array.isArray(r.valor));

  /** Fim da string que começa em s[i] === '"' (o índice depois das aspas), ou -1 se ela não fecha. */
  function fimDaString(s, i) {
    for (let j = i + 1; j < s.length; j += 1) {
      if (s[j] === '\\') j += 1;
      else if (s[j] === '"') return j + 1;
    }
    return -1;
  }

  /** Fim do objeto que começa em s[ini] === '{', ou -1 se o texto acaba antes. */
  function fimDoObjeto(s, ini) {
    let fundo = 0;
    for (let i = ini; i < s.length; i += 1) {
      const c = s[i];
      if (c === '"') {
        const f = fimDaString(s, i);
        if (f < 0) return -1;
        i = f - 1;
      } else if (c === '{' || c === '[') fundo += 1;
      else if (c === '}' || c === ']') { fundo -= 1; if (fundo === 0) return i + 1; }
    }
    return -1;
  }

  /** Conserta o que não muda o sentido. O que está dentro das aspas só ganha o escape da quebra de linha. */
  function remendar(s) {
    let out = '';
    for (let i = 0; i < s.length; i += 1) {
      if (s[i] === '"') {
        const f = fimDaString(s, i);
        const fim = f < 0 ? s.length : f;
        out += s.slice(i, fim).replace(/[\n\r\t]/g, (c) => ESCAPES[c]);
        i = fim - 1;
        continue;
      }
      if (s[i] === ',') {
        const resto = /^\s*[}\]]/.exec(s.slice(i + 1, i + 200));
        if (resto) continue; // vírgula sobrando antes de fechar
      }
      const nome = /^(?:True|False|None)\b/.exec(s.slice(i, i + 6));
      if (nome && !/[\w"]/.test(s[i - 1] || '')) { out += PYTHON[nome[0]]; i += nome[0].length - 1; continue; }
      out += s[i];
    }
    return out;
  }

  /**
   * Fecha um objeto cortado: guarda, a cada valor completo, onde dá para parar e o que falta fechar ali. -> texto | null
   * Valor completo: string com as aspas fechadas (que não seja o nome de um campo), número ou palavra com algo depois,
   * objeto ou lista fechados.
   */
  function fechar(s) {
    const pilha = []; // '}' ou ']' que faltam
    let bom = null; // { ate, falta }
    let campo = false; // a próxima string é o nome de um campo?
    const marcar = (ate) => { bom = { ate, falta: pilha.slice().reverse().join('') }; };
    for (let i = 0; i < s.length; i += 1) {
      const c = s[i];
      if (c === '{' || c === '[') {
        if (pilha.length >= MAX_FUNDO) return null;
        pilha.push(c === '{' ? '}' : ']');
        campo = c === '{';
        if (pilha.length === 1) marcar(i + 1);
      } else if (c === '}' || c === ']') {
        if (pilha.pop() !== c) return null;
        if (!pilha.length) return s.slice(0, i + 1);
        marcar(i + 1);
      } else if (c === ':') campo = false;
      else if (c === ',') campo = pilha[pilha.length - 1] === '}';
      else if (c === '"') {
        const f = fimDaString(s, i);
        if (f < 0) break;
        if (!campo) marcar(f);
        i = f - 1;
      } else if (/[-\w]/.test(c)) {
        const m = /^[-+.\w]+/.exec(s.slice(i, i + 40))[0];
        const fim = i + m.length;
        if (fim >= s.length) break; // pode ser meio número
        marcar(fim);
        i = fim - 1;
      }
    }
    return bom ? s.slice(0, bom.ate) + bom.falta : null;
  }

  const abrir = (s) => { const r = tentar(s) || tentar(remendar(s)); return objeto(r) ? r.valor : null; };

  /**
   * O primeiro objeto JSON do texto. -> { valor, cortado } | null
   * cortado: o texto acabou antes do objeto (o valor é o que deu para aproveitar). inteiro: true recusa esses.
   */
  function procurar(texto, { inteiro = false } = {}) {
    if (typeof texto !== 'string') return null;
    const s = texto.slice(0, MAX_TEXTO).replace(/<think>[\s\S]*?<\/think>/g, '');
    let ini = s.indexOf('{');
    for (let n = 0; ini >= 0 && n < MAX_INICIOS; n += 1) {
      const fim = fimDoObjeto(s, ini);
      if (fim > 0) {
        const valor = abrir(s.slice(ini, fim));
        if (valor) return { valor, cortado: false };
        ini = s.indexOf('{', fim);
        continue;
      }
      if (inteiro) return null; // o que vem depois pode ser só um pedaço de dentro do objeto cortado
      const pedaco = fechar(s.slice(ini));
      const valor = pedaco && abrir(pedaco);
      if (valor && Object.keys(valor).length) return { valor, cortado: true };
      ini = s.indexOf('{', ini + 1);
    }
    return null;
  }

  /** Só o objeto, para quem não precisa saber se veio cortado. */
  const ler = (texto, opts) => { const r = procurar(texto, opts); return r ? r.valor : null; };

  return { fechar, ler, procurar, remendar };
}));
