/*
 * Envia o pacote MSIX para a Microsoft Store pela API de envios do Partner Center (0.11.21, fatia 21.6).
 *   node scripts/loja.cjs --pacote Nexo-0.11.21.appx --zip envio.zip
 * Credenciais só pelo ambiente: STORE_TENANT_ID, STORE_CLIENT_ID, STORE_CLIENT_SECRET e STORE_APP_ID.
 * O app precisa existir na Store, com o primeiro envio feito à mão (classificação etária, textos e imagens).
 *
 * Um rascunho esquecido trava o próximo envio, então ele é apagado antes. Um envio que a Microsoft já está avaliando
 * NUNCA é apagado: o script avisa e termina sem erro. Sem dependências: só o fetch do Node.
 */
const fs = require('node:fs');
const path = require('node:path');

const LOGIN = 'https://login.microsoftonline.com';
const API = 'https://manage.devcenter.microsoft.com';
/** Rascunhos e envios que já falharam: só estes são apagados. */
const APAGAVEIS = new Set(['None', 'Canceled', 'PendingCommit', 'CommitFailed', 'PreProcessingFailed', 'CertificationFailed', 'PublishFailed', 'ReleaseFailed']);
const FALHAS = new Set(['CommitFailed', 'PreProcessingFailed', 'CertificationFailed', 'PublishFailed', 'ReleaseFailed']);

const ESTADOS = [...APAGAVEIS, 'CommitStarted', 'PreProcessing', 'Certification', 'PendingPublication', 'Publishing', 'Published', 'Release'];

/** A situação que a Store respondeu, só se for uma das documentadas: o texto vai para o registro da release. */
const estado = (valor) => ESTADOS.find((nome) => nome === valor) || 'desconhecida';

const DIGITOS = [...'0123456789'];
/** O número de um envio, que entra no endereço do próximo pedido: escrito de novo, algarismo por algarismo. */
function numero(id) {
  if (!/^\d{1,30}$/.test(String(id))) throw new Error('A Store devolveu um envio sem número.');
  return Array.from(String(id), (letra) => DIGITOS.find((algarismo) => algarismo === letra)).join('');
}

const dormir = (ms) => new Promise((ok) => { setTimeout(ok, ms); });

/** Os segredos do ambiente, ou um erro dizendo quais faltam (nunca o valor). */
function credenciais(env) {
  const nomes = ['STORE_TENANT_ID', 'STORE_CLIENT_ID', 'STORE_CLIENT_SECRET', 'STORE_APP_ID'];
  const faltam = nomes.filter((nome) => !String(env[nome] || '').trim());
  if (faltam.length) throw new Error(`Faltam no ambiente: ${faltam.join(', ')}.`);
  const [tenant, cliente, segredo, app] = nomes.map((nome) => env[nome].trim());
  if (!/^[\w.-]{1,80}$/.test(tenant)) throw new Error('STORE_TENANT_ID inválido.');
  if (!/^[A-Z0-9]{6,20}$/i.test(app)) throw new Error('STORE_APP_ID inválido (é o ID da Store, como 9NBLGGH4R315).');
  return { tenant, cliente, segredo, app };
}

/** Os pacotes do envio novo: os antigos saem, o desta versão entra. null = esta versão já está na Store. */
function pacotesDoEnvio(atuais, nome) {
  const antigos = Array.isArray(atuais) ? atuais : [];
  if (antigos.some((p) => p?.fileName === nome && p.fileStatus !== 'PendingDelete')) return null;
  return [...antigos.map((p) => ({ ...p, fileStatus: 'PendingDelete' })), { fileName: nome, fileStatus: 'PendingUpload', minimumDirectXVersion: 'None', minimumSystemRam: 'None' }];
}

function criarLoja({ env, fetchImpl = fetch, login = LOGIN, api = API, espera = dormir, registrar = console.log, conferirSas = true }) {
  const { tenant, cliente, segredo, app } = credenciais(env);
  const base = `/v1.0/my/applications/${encodeURIComponent(app)}`;
  let token = null;

  async function entrar() {
    const corpo = new URLSearchParams({ grant_type: 'client_credentials', client_id: cliente, client_secret: segredo, resource: API });
    const r = await fetchImpl(`${login}/${encodeURIComponent(tenant)}/oauth2/token`, { method: 'POST', body: corpo });
    const dados = await r.json().catch(() => ({}));
    if (!r.ok || !dados.access_token) throw new Error(`O Partner Center recusou a entrada (HTTP ${r.status}${dados.error ? `, ${dados.error}` : ''}).`);
    token = dados.access_token;
  }

  /** Um pedido à API. Leitura repete em erro passageiro; o que muda algo na Store vai uma vez só. */
  async function pedir(metodo, caminho, corpo) {
    const tentativas = metodo === 'GET' ? 4 : 1;
    for (let vez = 1; ; vez += 1) {
      const r = await fetchImpl(`${api}${caminho}`, {
        method: metodo, headers: { authorization: `Bearer ${token}`, ...(corpo ? { 'content-type': 'application/json' } : {}) },
        body: corpo ? JSON.stringify(corpo) : undefined
      });
      if (r.ok) return r.status === 204 ? null : r.json().catch(() => null);
      const passageiro = r.status === 429 || r.status >= 500;
      if (!passageiro || vez >= tentativas) {
        const texto = await r.text().catch(() => '');
        const erro = new Error(`A Store respondeu HTTP ${r.status} em ${metodo} ${caminho}: ${texto.slice(0, 400)}`);
        erro.status = r.status;
        throw erro;
      }
      await espera(5000 * vez);
    }
  }

  async function situacao(id) {
    const r = await pedir('GET', `${base}/submissions/${numero(id)}/status`);
    return { status: estado(r?.status), statusDetails: r?.statusDetails };
  }
  const apagar = (id) => pedir('DELETE', `${base}/submissions/${numero(id)}`);

  /** Tira do caminho um rascunho esquecido. false = há um envio em avaliação, que não pode ser tocado. */
  async function limparRascunho() {
    const pendente = (await pedir('GET', base))?.pendingApplicationSubmission?.id;
    if (!pendente) return true;
    const { status } = await situacao(pendente);
    if (!APAGAVEIS.has(status)) { registrar(`Já há um envio em andamento na Store (${status}). Nada foi mudado.`); return false; }
    try { await apagar(pendente); } catch (erro) {
      if (erro.status !== 409) throw erro; // 409: a Microsoft começou a avaliar entre a leitura e o pedido
      registrar('O envio pendente entrou em avaliação agora. Nada foi mudado.');
      return false;
    }
    registrar(`Rascunho antigo apagado (${status}).`);
    return true;
  }

  async function subir(destino, zip) {
    const url = new URL(destino);
    if (conferirSas && (url.protocol !== 'https:' || !url.hostname.endsWith('.blob.core.windows.net'))) throw new Error('A Store devolveu um endereço de envio fora do Azure.');
    const r = await fetchImpl(url, { method: 'PUT', headers: { 'x-ms-blob-type': 'BlockBlob' }, body: await fs.openAsBlob(zip) });
    if (!r.ok) throw new Error(`O arquivo não subiu (HTTP ${r.status}).`); // sem o endereço: ele dá acesso de escrita
  }

  /** Espera a Store aceitar o envio (sair de CommitStarted). A avaliação em si leva dias e não é esperada. */
  async function acompanhar(id, { cada = 30_000, vezes = 60 } = {}) {
    for (let vez = 0; vez < vezes; vez += 1) {
      const { status, statusDetails } = await situacao(id);
      if (FALHAS.has(status)) {
        const motivos = (statusDetails?.errors || []).map((e) => `${e.code}: ${e.details}`).join('; ');
        throw new Error(`A Store recusou o envio (${status}). ${motivos}`.trim());
      }
      if (status !== 'CommitStarted' && status !== 'PendingCommit') return status;
      await espera(cada);
    }
    return 'CommitStarted';
  }

  async function enviar({ pacote, zip }) {
    await entrar();
    if (!await limparRascunho()) return { enviado: false, motivo: 'em-andamento' };
    const envio = await pedir('POST', `${base}/submissions`);
    const pacotes = pacotesDoEnvio(envio.applicationPackages, path.basename(pacote));
    if (!pacotes) {
      await apagar(envio.id);
      registrar('Esta versão já está na Store.');
      return { enviado: false, motivo: 'ja-publicada' };
    }
    const { id, fileUploadUrl, ...resto } = envio;
    await pedir('PUT', `${base}/submissions/${numero(id)}`, { ...resto, applicationPackages: pacotes });
    await subir(fileUploadUrl, zip);
    await pedir('POST', `${base}/submissions/${numero(id)}/commit`);
    const status = await acompanhar(id);
    registrar(`Envio aceito pela Store (${status}). A avaliação da Microsoft segue no Partner Center.`);
    return { enviado: true, status };
  }

  return { acompanhar, enviar, entrar, limparRascunho };
}

function argumento(nome, argv = process.argv) {
  const i = argv.indexOf(nome);
  if (i < 0 || !argv[i + 1]) throw new Error(`Falta ${nome} <arquivo>.`);
  return argv[i + 1];
}

if (require.main === module) {
  (async () => {
    const pacote = argumento('--pacote');
    const zip = argumento('--zip');
    await criarLoja({ env: process.env }).enviar({ pacote, zip });
  })().catch((erro) => { console.error(erro.message); process.exitCode = 1; });
}

module.exports = { APAGAVEIS, credenciais, criarLoja, pacotesDoEnvio };
