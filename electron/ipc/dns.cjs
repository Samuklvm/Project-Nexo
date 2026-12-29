/*
 * Processo principal · o DNS deste PC (v0.11.21, A11; regras em electron/net/auto-dns.cjs). A troca pedida no diagnóstico de
 * rede e, para quem ligou o ajuste, a reserva: o Nexo põe o DNS público quando o da rede para e devolve quando ele volta.
 * A reserva só age pelo serviço do Nexo: nunca abre o pedido de permissão do Windows sozinha.
 */
const { net, powerMonitor } = require('electron');
const dns = require('dns');
const nodeNet = require('net');
const os = require('os');
const { PASSO_MS, PUBLIC, createReservaDeDns, naoMexer, servidores } = require('../net/auto-dns.cjs');
const { t } = require('../../src/i18n.js');

const CHAVE = 'rede.dns-reserva';
const AO_ABRIR_MS = 30000;
const AO_ACORDAR_MS = 15000;
const NOMES = ['www.microsoft.com', 'www.google.com', 'www.cloudflare.com', 'www.wikipedia.org'];
const POR_QUE_NAO = { empresa: 'system.rede.dnsEmpresa', vpn: 'system.rede.dnsVpn', proprio: 'system.rede.dnsProprio' };

module.exports = function instalar(nx) {
  const { abrirEstado, broker, crumb, elevate, netDoctor } = nx;
  const WINDOWS = process.platform === 'win32';

  const doBefore = (info) => {
    const fixos = [...(info.staticV4 || []), ...(info.staticV6 || [])];
    return { ifIndex: Number(info.ifIndex), adapter: info.adapter?.name || null, dhcp: !fixos.length, servers: fixos.slice(0, 6) };
  };
  const guardar = (antes) => nx.copias.guardar({ origem: 'rede', outros: [{ tipo: 'dns', alvo: { ifIndex: antes.ifIndex, adapter: antes.adapter }, antes: { dhcp: antes.dhcp, servers: antes.servers } }] });
  const peloServico = async (args) => { try { return (await broker.pedir('net-dns', args)).ok === true; } catch { return false; } };
  const deVolta = ({ ifIndex, dhcp, servers }) => (dhcp || !servers.length ? { ifIndex, reset: true } : { ifIndex, servers });

  let vez = 0;
  const reserva = createReservaDeDns({
    quer: () => nx.settings.dnsReserva === true,
    servidoresAgora: () => new dns.Resolver().getServers().filter((ip) => nodeNet.isIPv4(ip)).slice(0, 2),
    lerRede: () => netDoctor.systemInfo(),
    async responde(ip) {
      const quem = new dns.promises.Resolver({ timeout: 2500, tries: 1 });
      vez += 1;
      try { quem.setServers([ip]); await quem.resolve4(NOMES[vez % NOMES.length]); return true; } catch (erro) { return erro?.code === 'ENOTFOUND' || erro?.code === 'ENODATA'; }
    },
    async trocar(info) {
      await guardar(doBefore(info));
      return peloServico({ ifIndex: Number(info.ifIndex), servers: servidores(), doh: true });
    },
    voltar: (antes) => peloServico(deVolta(antes)),
    placas: () => os.networkInterfaces(),
    ler: () => abrirEstado().load(CHAVE)?.value || null, gravar: (estado) => abrirEstado().save(CHAVE, estado),
    avisar(o) {
      crumb('dns-reserva', o);
      if (o !== 'saiu') nx.notifyOnce(`dns-${o}-${new Date().toDateString()}`, t('system.rede.dnsParouTitulo'), t(o === 'entrou' ? 'system.rede.dnsReservaEntrou' : 'system.rede.dnsParouSemReserva'));
    }
  });
  const conferir = () => { if (WINDOWS && broker && !nx.medindo() && net.isOnline()) reserva.conferir().catch((erro) => crumb('dns-reserva', 'falhou', String(erro?.message || erro).slice(0, 80))); };
  if (WINDOWS && broker) {
    setTimeout(conferir, AO_ABRIR_MS).unref?.();
    setInterval(conferir, PASSO_MS).unref?.();
    powerMonitor.on('resume', () => setTimeout(conferir, AO_ACORDAR_MS));
  }

  /** A pessoa pediu pelo diagnóstico. Recusa rede de empresa aqui também: o PC pode ter mudado de rede desde a medição. */
  async function trocar(provider) {
    const id = PUBLIC[provider] ? provider : 'cloudflare';
    const emUso = reserva.emUso();
    await reserva.devolver();
    const info = await netDoctor.systemInfo();
    if (!Number(info.ifIndex)) throw new Error(t('system.rede.naoAcheiPlacaRedeLeva'));
    const porque = POR_QUE_NAO[naoMexer(info)];
    if (porque) throw new Error(t(porque));
    const before = reserva.emUso() ? emUso.antes : doBefore(info); // sem o serviço, a reserva ainda está lá: o "antes" é o dela
    const servers = servidores(id);
    await guardar(before);
    const answer = await elevate('net-dns', { ifIndex: before.ifIndex, servers, doh: before.dhcp });
    if (answer.declined) return { declined: true };
    if (!answer.result?.ok) throw new Error(answer.result?.note || t('system.rede.windowsNaoAceitouTrocarDns'));
    reserva.esquecer(); // agora o DNS é escolha da pessoa
    return { ok: true, before, after: { provider: id, label: PUBLIC[id].label, servers, doh: answer.result.doh === true } };
  }
  async function voltar(before) {
    const servers = (Array.isArray(before?.servers) ? before.servers : []).map(String).filter((ip) => nodeNet.isIP(ip)).slice(0, 6);
    const answer = await elevate('net-dns', deVolta({ ifIndex: Number(before?.ifIndex), dhcp: before?.dhcp === true, servers }));
    if (answer.declined) return { declined: true };
    if (!answer.result?.ok) throw new Error(answer.result?.note || t('system.rede.windowsNaoAceitouVoltarDns'));
    return { ok: true };
  }
  /** "Voltar já ao DNS da rede": sem o serviço, com a permissão do Windows. */
  async function largarReserva() {
    const estado = reserva.emUso();
    if (!estado || await reserva.devolver()) return { ok: true };
    const feito = await voltar(estado.antes);
    if (feito.ok) reserva.esquecer();
    return feito;
  }

  nx.dns = { conferir, devolver: () => reserva.devolver(), emUso: reserva.emUso, largarReserva, trocar, voltar };
};
