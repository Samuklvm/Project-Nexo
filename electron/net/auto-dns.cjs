/*
 * O DNS que não deixa a internet parar (v0.11.21, A11). Regras, sem tocar no sistema:
 *
 *   naoMexer(info)      → '' ou por que o DNS desta rede não se troca:
 *                         empresa   PC de domínio, de conta da empresa ou com regra de DNS do administrador
 *                         vpn       a internet sai por uma rede virtual
 *                         proprio   o DNS é uma máquina da rede que não é o roteador (servidor da empresa, Pi-hole…)
 *                         escolhido a pessoa (ou outro programa) já pôs um DNS fixo: só a troca automática respeita
 *   servidores(id)      → os dois provedores, o escolhido primeiro: se ele parar, o Windows usa o outro sozinho
 *   maisRapido(medida)  → { id, ms, doh }
 *
 *   createReservaDeDns({ … }) → { conferir(), devolver(), emUso() }
 *     O DNS da rede parou e o público responde: põe o público, e devolve quando o da rede volta, quando o PC muda de rede
 *     ou quando a pessoa desliga o ajuste.
 */
'use strict';

const { createHash } = require('node:crypto');

/*
 * DNS públicos oficiais (Cloudflare e Google). Os endereços fixos são de propósito: são o serviço público documentado
 * por cada empresa, usados para comparar com o DNS da sua rede e, se você escolher, como DNS do PC (reversível).
 */
const PUBLIC = Object.freeze({
  cloudflare: { label: 'Cloudflare', v4: ['1.1.1.1', '1.0.0.1'], v6: ['2606:4700:4700::1111', '2606:4700:4700::1001'], doh: 'https://cloudflare-dns.com/dns-query' }, // NOSONAR: DNS público oficial (https://1.1.1.1)
  google: { label: 'Google', v4: ['8.8.8.8', '8.8.4.4'], v6: ['2001:4860:4860::8888', '2001:4860:4860::8844'], doh: 'https://dns.google/dns-query' } // NOSONAR: DNS público oficial (https://developers.google.com/speed/public-dns)
});
const PASSO_MS = 60000;
const DE_NOVO_MS = 4000;
const TENTATIVAS = 3;
const VOLTAR_A_CADA = 5; // com a reserva em uso, o DNS da rede é testado a cada 5 voltas

const LOCAL = /^(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/;
const local = (ip) => LOCAL.test(String(ip));

function naoMexer(info) {
  if (info?.empresa === true) return 'empresa';
  if (info?.virtual === true) return 'vpn';
  const fixos = [...(info?.staticV4 || []), ...(info?.staticV6 || [])];
  if ((info?.dnsV4 || []).some((ip) => local(ip) && ip !== info.gateway)) return 'proprio';
  return fixos.length ? 'escolhido' : '';
}

function servidores(id) {
  const primeiro = PUBLIC[id] ? id : 'cloudflare';
  const ordem = [PUBLIC[primeiro], ...Object.entries(PUBLIC).filter(([outro]) => outro !== primeiro).map(([, p]) => p)];
  return [...ordem.map((p) => p.v4[0]), ...ordem.map((p) => p.v6[0])];
}

/** Pelo DNS criptografado quando os dois foram medidos assim; senão, pelo comum. */
function maisRapido({ doh, comum }) {
  const lista = (m, eDoh) => Object.keys(PUBLIC).map((id) => ({ id, ms: m?.[id]?.medianMs, doh: eDoh })).filter((p) => Number.isFinite(p.ms));
  const cripto = lista(doh, true);
  const [melhor] = (cripto.length === Object.keys(PUBLIC).length ? cripto : lista(comum, false)).sort((a, b) => a.ms - b.ms);
  return melhor || null;
}

/** A rede em que esta placa está, para notar quando o notebook vai para outra. Só uma marca: nada disso sai do PC. */
function marcaDaRede(placas, nome) {
  const daPlaca = (placas?.[nome] || []).filter((a) => !a.internal && (a.family === 'IPv4' || a.family === 4));
  if (!daPlaca.length) return null; // cabo solto ou Wi-Fi desligado: ainda não dá para dizer que mudou
  const rede = (a) => { const mascara = a.netmask.split('.').map(Number); return a.address.split('.').map((n, i) => Number(n) & mascara[i]).join('.'); };
  return createHash('sha256').update(daPlaca.map(rede).sort().join(' ')).digest('hex').slice(0, 16);
}

/**
 * lerRede()                → a leitura do diagnóstico (servidores, roteador, empresa)
 * responde(servidor)       → true se ele acha um nome conhecido
 * trocar(info), voltar(antes) → true quando o Windows aceitou, sem perguntar nada à pessoa
 * ler(), gravar(estado)    → { antes, dhcp, marca, at } ou null, guardado em disco
 * avisar('entrou' | 'saiu' | 'parado')
 */
function createReservaDeDns({ quer, servidoresAgora, lerRede, responde, trocar, voltar, placas, ler, gravar, avisar, now = Date.now, dormir = (ms) => new Promise((pronto) => { setTimeout(pronto, ms); }) }) {
  let deixada = ''; // os servidores que pararam numa rede em que o Nexo não mexe: não insiste
  let voltas = 0;
  let andando = null;

  const algum = async (lista) => (await Promise.all(lista.map((ip) => responde(ip)))).includes(true);
  async function parou(lista) {
    for (let i = 0; i < TENTATIVAS; i += 1) {
      // eslint-disable-next-line no-await-in-loop -- uma pergunta de cada vez: a falha pode ser de um segundo só
      if (i) await dormir(DE_NOVO_MS);
      // eslint-disable-next-line no-await-in-loop -- idem
      if (await algum(lista)) return false;
    }
    return true;
  }

  async function entrar() {
    const agora = servidoresAgora();
    if (!agora.length || agora.join() === deixada || !await parou(agora)) { if (agora.join() !== deixada) deixada = ''; return; }
    if (!await algum(Object.values(PUBLIC).map((p) => p.v4[0]))) return; // é a internet, não o DNS
    const info = await lerRede();
    const marca = marcaDaRede(placas(), info?.adapter?.name);
    if (!info?.ifIndex || !marca || naoMexer(info) !== '') { deixada = agora.join(); return; }
    if (!await trocar(info)) { deixada = agora.join(); avisar('parado'); return; }
    gravar({ antes: { ifIndex: info.ifIndex, adapter: info.adapter.name, dhcp: true, servers: [] }, dhcp: info.dnsV4, marca, at: now() });
    voltas = 0;
    avisar('entrou');
  }
  async function sair(estado) {
    if (!await voltar(estado.antes)) return false; // sem o serviço agora: tenta na próxima volta
    gravar(null);
    return true;
  }
  async function comReserva(estado) {
    const marca = marcaDaRede(placas(), estado.antes.adapter);
    if (!quer() || (marca && marca !== estado.marca)) { await sair(estado); return; }
    voltas += 1;
    if (voltas % VOLTAR_A_CADA || !marca) return;
    for (let i = 0; i < TENTATIVAS; i += 1) {
      // eslint-disable-next-line no-await-in-loop -- só volta quando ele responde seguido
      if (i) await dormir(DE_NOVO_MS);
      // eslint-disable-next-line no-await-in-loop -- idem
      if (!await algum(estado.dhcp)) return;
    }
    if (await sair(estado)) avisar('saiu');
  }

  async function volta() {
    const estado = ler();
    if (estado) await comReserva(estado);
    else if (quer()) await entrar();
  }
  return {
    conferir() { andando ||= volta().finally(() => { andando = null; }); return andando; },
    /** Antes de uma troca feita pela pessoa ou de desinstalar: o DNS da rede de volta. */
    async devolver() { await andando?.catch(() => {}); const estado = ler(); return estado ? sair(estado) : true; },
    esquecer() { if (ler()) gravar(null); },
    emUso: () => ler() || null
  };
}

module.exports = { PASSO_MS, PUBLIC, createReservaDeDns, local, maisRapido, marcaDaRede, naoMexer, servidores };
