/*
 * Leituras que a IA faz pelos canais que a tela já usa (0.11.18, fatia 18.5c). Cada uma escolhe os campos que saem: a
 * resposta vai para o provedor de IA que a pessoa conectou, então nada de caminho, comando, nome de usuário nem lista
 * inteira. Nenhuma muda o PC. canal(nome, ...args) chama o mesmo tratador da tela.
 *
 * Fala: o cartão mostra o resumo (no idioma da pessoa); a IA recebe os dados.
 */
'use strict';

const { t, tp } = require('../../src/i18n.js');
const DriverRules = require('../../src/drivers.js');

const MAX_ITENS = 12;
const lista = (v, n = MAX_ITENS) => (Array.isArray(v) ? v.slice(0, n) : []);
const texto = (v, n = 100) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : null);
const gb = (v) => (Number.isFinite(v) ? Math.round(v / 1073741824) : null);
const data = (v) => (Number.isFinite(v) ? new Date(v).toISOString().slice(0, 16) : null);

function createLeituras({ canal }) {
  const li = (n) => tp('system.ia.leitura.itens', n);
  const pronto = () => t('system.ia.leitura.pronta');
  const ler = (name, description, run) => ({ name, classe: 'leitura', description, params: { properties: {} }, run });
  /** Uma lista de um canal: quantos itens há e os primeiros, só com os campos escolhidos. */
  const listar = (name, description, nome, args, campos, pegar = (r) => r) => ler(name, description, async () => {
    const itens = pegar(await canal(nome, ...args));
    const total = Array.isArray(itens) ? itens.length : 0;
    return { ok: true, resumo: li(total), dados: { total, itens: lista(itens).map((item) => campos(item)) } };
  });

  return [
    listar('sessoes_listar', 'Lista as últimas sessões gravadas (jogo, duração, FPS médio e a conclusão).', 'cortex:sessions-page', [{ limit: 8 }],
      (s) => ({ quando: data(s.at), jogo: texto(s.game || s.name, 60), minutos: Number.isFinite(s.durationS) ? Math.round(s.durationS / 60) : null, fps: Number.isFinite(s.fpsAvg) ? Math.round(s.fpsAvg) : null, conclusao: texto(s.conclusion, 160) }), (r) => r?.items),
    listar('cortex_descobertas', 'Lista as ideias que o Cortex achou na internet para este PC e o que já testou delas.', 'cortex:discoveries', [],
      (d) => ({ titulo: texto(d.titulo), porque: texto(d.porque, 160), estado: d.status, veredito: d.verdict || null }), (r) => r?.items),
    listar('memoria_travadas', 'Lista as travadas e quedas dos últimos 30 dias, com os sinais que o Cortex guardou.', 'cortex:incidentes', [],
      (i) => ({ quando: data(i.at), porque: texto(i.porque, 120), emJogo: i.jogo === true, sinais: lista(i.sinais, 3).map((s) => texto(s?.texto, 100)) })),
    listar('memoria_erros', 'Lista os erros do próprio Nexo, agrupados, do mais novo ao mais antigo.', 'log:list', [{ limit: 8 }],
      (e) => ({ quando: data(e.lastAt), nivel: e.level, mensagem: texto(e.message, 160), vezes: e.count }), (r) => r?.groups),
    listar('memoria_copias', 'Lista as cópias que o Nexo guardou antes de mudar o PC (servem para voltar atrás).', 'copies:list', [],
      (c) => ({ quando: data(c.at), origem: texto(c.origem, 40), itens: c.itens })),
    ler('pc_agora', 'Mede agora: uso do processador e da memória e a temperatura mais alta.', async () => {
      const s = await canal('system:snapshot');
      const temps = Object.values(s?.temperatureReadings || {}).flat().map((r) => r?.celsius).filter(Number.isFinite);
      const dados = {
        processador: Number.isFinite(s?.cpuUsage) ? `${Math.round(s.cpuUsage)}%` : null, memoriaEmUso: Number.isFinite(s?.memoryPercent) ? `${s.memoryPercent}%` : null,
        memoriaTotal: gb(s?.memoryTotalBytes) ? `${gb(s.memoryTotalBytes)} GB` : null, maisQuente: temps.length ? `${Math.round(Math.max(...temps))} °C` : null
      };
      const partes = [dados.processador && t('system.ia.leitura.cpuAgora', { uso: dados.processador }), dados.memoriaEmUso && t('system.ia.leitura.memoriaAgora', { uso: dados.memoriaEmUso }), dados.maisQuente];
      return { ok: true, resumo: partes.filter(Boolean).join(' · ') || pronto(), dados };
    }),
    listar('pc_unidades', 'Lista as unidades de disco: tamanho e espaço livre.', 'drives:list', [],
      (d) => ({ unidade: texto(d.letter, 20), sistema: texto(d.fileSystem, 20), totalGb: gb(d.sizeBytes), livreGb: gb(d.freeBytes) })),
    listar('pc_inicializacao', 'Lista os programas que abrem junto com o PC (só os nomes).', 'startup:list', [], (p) => ({ nome: texto(p.name, 60) })),
    ler('drivers_verificar', 'Verifica os drivers instalados, sem internet: quantos estão em dia e quais pedem atenção.', async () => {
      const modelo = DriverRules.build(await canal('drivers:scan', { online: false }), Date.now());
      const atencao = (modelo.groups || []).flatMap((g) => g.items).filter(DriverRules.needsAttention);
      return { ok: true, resumo: li(modelo.summary?.total || 0), dados: { resumo: modelo.summary, atencao: lista(atencao).map((i) => ({ nome: texto(i.name, 80), estado: i.state, versao: texto(i.installed?.version, 40) })) } };
    }),
    ler('limpeza_previa', 'Calcula quanto espaço a limpeza de temporários antigos libera, sem apagar nada.', async () => {
      const p = await canal('cleanup:preview');
      return { ok: true, resumo: pronto(), dados: { arquivos: p.fileCount, mb: Math.round((p.bytes || 0) / 1048576), maisVelhosQueDias: p.minAgeDays }, medido: { valor: Math.round((p.bytes || 0) / 1048576), unidade: 'MB' } };
    }),
    ler('memoria_laboratorio', 'Diz quantas rodadas o laboratório já fez e quantos ajustes têm evidência neste PC.', async () => {
      const m = await canal('cortex:lab-memory');
      return { ok: true, resumo: pronto(), dados: { rodadas: m.totalRuns, ajustesComEvidencia: Object.keys(m.evidence || {}).length, bloqueados: lista(m.tabu).length, ultima: data(m.runs?.[0]?.at) } };
    }),
    ler('lab_situacao', 'Diz se o laboratório está rodando, se há um ajuste por devolver e quantos ajustes ele testa aqui.', async () => {
      const s = await canal('lab:status');
      return { ok: true, resumo: pronto(), dados: { rodando: s.running === true, porDevolver: s.pending === true, ajustes: lista(s.space, 200).length } };
    }),
    ler('forja_pedidos', 'Mostra a ferramenta ou manutenção que o Cortex pediu para usar e espera a sua resposta.', async () => {
      const p = await canal('cortex:tool-ask');
      return { ok: true, resumo: pronto(), dados: p ? { quando: data(p.at), tipo: texto(p.action?.type, 40), texto: texto(p.text, 200) } : { pedido: null } };
    }),
    ler('nexo_agora', 'Diz o que está rodando no Nexo agora: otimização, laboratório, teste com reinício e a versão do app.', async () => {
      const [info, opt, lab, reinicio] = await Promise.all([canal('app:info'), canal('opt:status'), canal('lab:status'), canal('reboot:status')]);
      return { ok: true, resumo: pronto(), dados: { versao: info?.version, sistema: info?.platform, otimizando: opt?.running === true, laboratorio: lab?.running === true, testeComReinicio: reinicio?.state?.status || null } };
    })
  ];
}

module.exports = { createLeituras };
