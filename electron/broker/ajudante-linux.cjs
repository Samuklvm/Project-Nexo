/*
 * Ajudante do Nexo no Linux (0.11.18, fatia 18.3c): a parte equivalente ao serviço do Windows, só no pacote .deb.
 * Quem faz é installer/linux/nexo-helper.py, aberto pelo systemd a cada conexão. Na AppImage (ou sem o ajudante) nada
 * daqui responde e o app segue pelo pkexec, que pede a senha.
 *
 * createAjudante({ net, caminho }) → a mesma forma de createManutencao (Windows), mais o que só existe aqui:
 *   .rodar(skill, montagem) → { ok, code, resumo } | { ok: false, cortada: true }  (o Cortex)
 *   .parar()                → fecha a conexão do TRIM em andamento (o ajudante sai junto); diz se havia um
 *   .podeSozinho()          → true se o TRIM roda sem perguntar nada (ajudante instalado e polkit de acordo)
 *   .trim(montagem)         → { ok: true, resumo } | { ok: false, motivo, usarSenha } | { ok: false, cortada: true }
 */
const { t } = require('../../src/i18n.js');

const CAMINHO = '/run/nexo-helper.sock';
const TETO_RESPOSTA = 4096;
const ESPERA_STATUS_MS = 30 * 1000;
const ESPERA_TRIM_MS = 60 * 60 * 1000;
const VALE_MS = 5 * 60 * 1000;
/** Motivos em que o TRIM nem começou (sem ajudante, sem autorização, montagem que ele não atende): vale o pkexec. */
const PEDIR_SENHA = new Set(['ausente', 'autorizacao', 'programa', 'processo', 'pedido', 'montagem']);
const tamanho = (bytes) => `${(bytes / 1024 ** 3).toFixed(1)} GiB`;

function createAjudante({ net = require('node:net'), caminho = CAMINHO, now = Date.now } = {}) {
  let atual = null;
  let lido = null;

  /** Um pedido por conexão. Nunca lança: sem resposta válida, o motivo é 'ausente' (não conectou) ou 'resposta'. */
  function pedir(pedido, espera, aoAbrir = () => {}) {
    return new Promise((resolve) => {
      let conectou = false;
      let texto = '';
      const conexao = net.createConnection(caminho);
      const fim = (resposta) => { clearTimeout(relogio); conexao.destroy(); resolve(resposta); };
      const relogio = setTimeout(() => fim({ ok: false, motivo: 'tempo' }), espera);
      aoAbrir(conexao);
      conexao.setEncoding('utf8');
      conexao.on('connect', () => { conectou = true; conexao.write(`${JSON.stringify({ v: 1, ...pedido })}\n`); });
      conexao.on('data', (parte) => {
        texto += parte;
        if (texto.length > TETO_RESPOSTA) { fim({ ok: false, motivo: 'resposta' }); return; }
        const corte = texto.indexOf('\n');
        if (corte < 0) return;
        try {
          const lida = JSON.parse(texto.slice(0, corte));
          fim(lida && typeof lida.ok === 'boolean' ? lida : { ok: false, motivo: 'resposta' });
        } catch { fim({ ok: false, motivo: 'resposta' }); }
      });
      conexao.on('error', () => fim({ ok: false, motivo: conectou ? 'resposta' : 'ausente' }));
      conexao.on('close', () => fim({ ok: false, motivo: conectou ? 'resposta' : 'ausente' }));
    });
  }

  /** Vale por 5 minutos: a sala do Cortex pergunta a cada atualização, e cada pergunta abre um processo. */
  async function podeSozinho() {
    if (lido && now() - lido.at < VALE_MS) return lido.pode;
    const resposta = await pedir({ verbo: 'status' }, ESPERA_STATUS_MS);
    lido = { at: now(), pode: resposta.ok === true && resposta.autorizado === true };
    return lido.pode;
  }

  async function trim(montagem) {
    const trabalho = { conexao: null, cortada: false };
    atual = trabalho;
    try {
      const resposta = await pedir({ verbo: 'trim', montagem: String(montagem) }, ESPERA_TRIM_MS, (conexao) => { trabalho.conexao = conexao; });
      if (trabalho.cortada) return { ok: false, cortada: true };
      if (resposta.ok) return { ok: true, resumo: `${montagem}: ${tamanho(Number(resposta.bytes) || 0)}` };
      return { ok: false, motivo: String(resposta.motivo).slice(0, 40), usarSenha: PEDIR_SENHA.has(resposta.motivo) };
    } finally { if (atual === trabalho) atual = null; }
  }

  async function rodar(skill, montagem) {
    if (skill !== 'otimizar-unidade') return { ok: false, resumo: t('ajustes.servico.habilidadeIndisponivelNesteSistema') };
    const feito = await trim(montagem);
    if (feito.cortada) return feito;
    return feito.ok ? { ok: true, code: 0, resumo: feito.resumo } : { ok: false, code: null, resumo: `ajudante: ${feito.motivo}` };
  }

  async function parar() {
    if (!atual) return false;
    atual.cortada = true;
    atual.conexao.destroy();
    return true;
  }

  return { parar, podeSozinho, rodar, trim };
}

module.exports = { CAMINHO, createAjudante };
