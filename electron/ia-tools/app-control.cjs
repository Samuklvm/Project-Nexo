/*
 * Ferramentas da IA para o próprio app (0.11.17, itens 22 e 23): a IA opera o Nexo por ferramentas tipadas, no lugar
 * das regexes do antigo commandOf. Cada uma diz a classe (matriz do schema.cjs), o schema dos argumentos e, quando muda
 * algo, como voltar (undo). Nada aqui decide sozinho se roda: quem decide é o executor, pela classe e pela permissão.
 *
 * deps (todas opcionais; sem a peça, a ferramenta responde que não está disponível e nada muda):
 *   cortex        { settings, setSettings, testNow, cancelActive, list, stats, proposals }
 *   bench         { cpu(mode, ms), local(mode, ms), busy() }
 *   imunidade     { scan() }            avisos já resumidos (Imunidade.avisos)
 *   rede          { diagnose() }        { summary, problems, warnings }
 *   biblioteca    { list() }
 *   sync          { status() }        o status() do motor do Sync 2.0 (vault, queue, lastSyncAt, lastError)
 *   conexoes      { state() }         o ia.state() (providers e paidKeys; nenhuma chave sai daqui)
 */
'use strict';

const { t, tp, fmtNumber, fmtList } = require('../../src/i18n.js');

/** Onde a navegação leva: view do app, sala do Cortex e a seção para rolar. */
const AREAS = {
  inicio: { view: 'home' },
  conversa: { view: 'cortex', part: 'conversa' },
  investigacoes: { view: 'cortex', part: 'investigacoes' },
  analise: { view: 'cortex', part: 'analise' },
  otimizador: { view: 'cortex', part: 'analise' },
  sessoes: { view: 'cortex', part: 'sessoes' },
  laboratorio: { view: 'cortex', part: 'laboratorio' },
  saude: { view: 'cortex', part: 'saude' },
  imunidade: { view: 'cortex', part: 'saude', anchor: 'cx-imunidade' },
  rede: { view: 'cortex', part: 'saude', anchor: 'net-doctor' },
  drivers: { view: 'drivers' },
  atlas: { view: 'atlas' },
  biblioteca: { view: 'library' },
  hardware: { view: 'hardware' },
  atualizacoes: { view: 'settings', anchor: 'update-panel' },
  ajustes: { view: 'settings' },
  aparencia: { view: 'settings', anchor: 'sky-settings' },
  sync: { view: 'settings', anchor: 'sync2-sheet' },
  conexoes: { view: 'settings', anchor: 'connections-sheet' },
  ia: { view: 'settings', anchor: 'ia-sheet' }
};
// O nome que a pessoa lê na aba ou no menu; as partes sem aba têm nome próprio (system.ia.area.*).
const ABAS = { inicio: 'nav.home', drivers: 'nav.drivers', atlas: 'nav.atlas', biblioteca: 'nav.games', hardware: 'nav.hardware', ajustes: 'nav.settings' };
const SALAS = new Set(['conversa', 'investigacoes', 'analise', 'sessoes', 'laboratorio', 'saude']);
const nomeArea = (id) => t(ABAS[id] || (SALAS.has(id) ? `cortex.room.${id}.name` : `system.ia.area.${id}`));
const BENCHES = {
  'cpu-single': { kind: 'cpu', mode: 'single', ms: 800 }, 'cpu-multi': { kind: 'cpu', mode: 'multi', ms: 800 }, 'cpu-burst': { kind: 'cpu', mode: 'burst', ms: 800 },
  memoria: { kind: 'local', mode: 'memory', ms: 800 }, disco: { kind: 'local', mode: 'disk', ms: 800 }
};
const PERMISSOES = ['observar', 'pedir', 'sozinho'];

const fixed = (v, n = 2) => (Number.isFinite(v) ? Number(v.toFixed(n)) : null);
/** A peça que falta (system.ia.app.semPeca.*). */
const none = (peca) => ({ ok: false, resumo: t(`system.ia.app.semPeca.${peca}`) });
const PERM = { observar: 'cortex.status.permObservar', pedir: 'cortex.status.permPedir', sozinho: 'cortex.status.permSozinho' };
const nomePerm = (id) => (Object.hasOwn(PERM, id) ? t(PERM[id]) : String(id || ''));
const naoAceitou = (out) => ({ ok: false, resumo: out?.reason ? t('system.ia.app.naoAceitou', { motivo: out.reason }) : t('system.ia.app.naoAceitouPagina') });

function createAppTools(deps = {}) {
  const { cortex, bench, imunidade, rede, biblioteca, sync, conexoes } = deps;
  const has = (obj, ...fns) => Boolean(obj) && fns.every((f) => typeof obj[f] === 'function');

  return [
    {
      name: 'app_abrir', classe: 'leitura',
      description: 'Abre uma parte do Nexo na tela (sala do Cortex, página ou painel de ajustes).',
      params: { properties: { area: { type: 'string', enum: Object.keys(AREAS) } }, required: ['area'] },
      async run({ area }) { return { ok: true, resumo: t('system.ia.app.abri', { area: nomeArea(area) }), navegar: { area, ...AREAS[area] } }; }
    },
    {
      name: 'cortex_estado', classe: 'leitura',
      description: 'Lê o estado do Cortex: permissão, modos, investigações abertas e o que está testando agora.',
      params: { properties: {} },
      async run() {
        if (!has(cortex, 'settings', 'stats', 'list')) return none('controle');
        const [s, stats, list] = await Promise.all([cortex.settings(), cortex.stats(), cortex.list({ limit: 20 })]);
        const abertas = (Array.isArray(list) ? list : []).filter((i) => i && i.status !== 'concluida').slice(0, 8).map((i) => ({ inv: i.inv, sintoma: i.symptom, status: i.status }));
        const dados = { permissao: s?.permission, testarComUso: s?.emUso === true, semInterrupcoes: s?.semInterrupcoes?.on === true, provadas: stats?.provadas ?? null, abertas };
        return { ok: true, resumo: tp('system.ia.app.estado', abertas.length, { permissao: nomePerm(dados.permissao) }), dados };
      }
    },
    {
      name: 'cortex_permissao', classe: 'destrutiva',
      description: 'Muda quanto o Cortex pode agir sozinho: observar (nunca mexe), pedir (pergunta antes) ou sozinho (testa ajustes de risco baixo).',
      params: { properties: { permissao: { type: 'string', enum: PERMISSOES } }, required: ['permissao'] },
      async run({ permissao }) {
        if (!has(cortex, 'settings', 'setSettings')) return none('controle');
        const before = (await cortex.settings())?.permission;
        if (before === permissao) return { ok: true, resumo: t('system.ia.app.permJaEstava', { permissao: nomePerm(permissao) }) };
        const out = await cortex.setSettings({ permission: permissao });
        if (!out?.ok) return naoAceitou(out);
        return { ok: true, resumo: t('system.ia.app.permMudou', { antes: nomePerm(before), depois: nomePerm(permissao) }), undo: PERMISSOES.includes(before) ? { permissao: before } : null };
      },
      async undo(args) { return this.run(args); }
    },
    {
      name: 'cortex_modos', classe: 'reversivel',
      description: 'Liga ou desliga os modos do Cortex: testarComUso (testa mesmo com a pessoa no PC) e semInterrupcoes (não chama atenção sozinho).',
      params: { properties: { testarComUso: { type: 'boolean' }, semInterrupcoes: { type: 'boolean' } } },
      async run(args) {
        if (!has(cortex, 'settings', 'setSettings')) return none('controle');
        if (args.testarComUso === undefined && args.semInterrupcoes === undefined) return { ok: false, resumo: t('system.ia.app.nenhumModo') };
        const s = await cortex.settings();
        if (args.testarComUso === true && s?.permission === 'observar') return { ok: false, resumo: t('system.ia.app.observarNaoTesta') };
        const before = { testarComUso: s?.emUso === true, semInterrupcoes: s?.semInterrupcoes?.on === true };
        const patch = {};
        if (typeof args.testarComUso === 'boolean') patch.emUso = args.testarComUso;
        if (typeof args.semInterrupcoes === 'boolean') patch.semInterrupcoes = args.semInterrupcoes;
        const out = await cortex.setSettings(patch);
        if (!out?.ok) return naoAceitou(out);
        const undo = {};
        if ('emUso' in patch) undo.testarComUso = before.testarComUso;
        if ('semInterrupcoes' in patch) undo.semInterrupcoes = before.semInterrupcoes;
        const partes = [
          ...('emUso' in patch ? [t(patch.emUso ? 'system.ia.app.usoLigado' : 'system.ia.app.usoDesligado')] : []),
          ...('semInterrupcoes' in patch ? [t(patch.semInterrupcoes ? 'system.ia.app.silencioLigado' : 'system.ia.app.silencioDesligado')] : [])
        ];
        return { ok: true, resumo: t('system.ia.app.modosPronto', { modos: fmtList(partes) }), undo };
      },
      async undo(args) { return this.run(args); }
    },
    {
      name: 'cortex_testar_agora', classe: 'reversivel',
      description: 'Roda já o passo que espera numa investigação (o ajuste testado volta ao original no fim). Sem inv: a única que espera.',
      params: { properties: { inv: { type: 'integer', minimum: 1, maximum: 1e9 } } },
      async run({ inv }) {
        if (!has(cortex, 'list', 'testNow')) return none('testarAgora');
        const waiting = (await cortex.list({ limit: 50 }) || []).filter((i) => i?.status === 'aguardando');
        const target = inv ? waiting.find((i) => i.inv === inv) : waiting.length === 1 ? waiting[0] : null;
        if (!target) return { ok: false, resumo: waiting.length > 1 ? tp('system.ia.app.variosEsperando', waiting.length, { lista: waiting.slice(0, 5).map((i) => `#${i.inv}`).join(', ') }) : t('system.ia.app.nadaEsperando') };
        const out = await cortex.testNow(target.inv);
        if (!out?.ok) return { ok: false, resumo: out?.reason ? t('system.ia.app.naoIniciei', { motivo: out.reason }) : t('system.ia.app.naoInicieiTravas') };
        return { ok: true, resumo: t('system.ia.app.rodeiPasso', { inv: target.inv }), dados: { inv: target.inv, status: out.status || null } };
      }
    },
    {
      name: 'cortex_parar', classe: 'leitura',
      description: 'Interrompe o teste ou a análise que o Cortex estiver rodando agora (nada fica mudado).',
      params: { properties: {} },
      async run() {
        if (!has(cortex, 'cancelActive')) return none('parar');
        const ok = (await cortex.cancelActive()) === true;
        return { ok: true, resumo: t(ok ? 'system.ia.app.parei' : 'system.ia.app.nadaRodando') };
      }
    },
    {
      name: 'lab_medir', classe: 'leitura',
      description: 'Mede agora, por menos de 1 s: cpu-single, cpu-multi, cpu-burst, memoria (latência) ou disco (gravação aleatória, arquivo temporário de 4 MiB).',
      params: { properties: { teste: { type: 'string', enum: Object.keys(BENCHES) } }, required: ['teste'] },
      async run({ teste }) {
        const b = BENCHES[teste];
        if (!has(bench, b.kind)) return none('medicao');
        if (typeof bench.busy === 'function' && await bench.busy()) return { ok: false, resumo: t('system.ia.app.medindo') };
        const r = await bench[b.kind](b.mode, b.ms);
        if (b.mode === 'memory') {
          const reads = Number(r?.detail?.readsPerUs);
          if (!(reads > 0)) return { ok: false, resumo: t('system.ia.app.semResultado.memoria') };
          return { ok: true, resumo: t('system.ia.app.mediuMemoria', { n: fmtNumber(fixed(reads)) }), medido: { valor: fixed(reads), unidade: t('system.ia.app.un.leiturasUs') } };
        }
        if (b.mode === 'disk') {
          const p50 = Number(r?.detail?.p50);
          if (!(p50 >= 0) || !(r?.detail?.samples > 0)) return { ok: false, resumo: t('system.ia.app.semResultado.disco') };
          return { ok: true, resumo: t('system.ia.app.mediuDisco', { n: fmtNumber(Math.round(p50)) }), medido: { valor: Math.round(p50), unidade: t('system.ia.app.un.usMediana') } };
        }
        if (!(r?.mopsPerSec > 0)) return { ok: false, resumo: t('system.ia.app.semResultado.cpu') };
        return { ok: true, resumo: tp('system.ia.app.mediuCpu', r.threads, { modo: b.mode, n: fmtNumber(fixed(r.mopsPerSec)) }), medido: { valor: fixed(r.mopsPerSec), unidade: t('system.ia.app.un.mops') } };
      }
    },
    {
      name: 'imunidade_verificar', classe: 'leitura',
      description: 'Roda a verificação da Imunidade (SSD, telas azuis, drivers) e devolve os avisos.',
      params: { properties: {} },
      async run() {
        if (!has(imunidade, 'scan')) return none('imunidade');
        const r = await imunidade.scan();
        const avisos = Array.isArray(r?.avisos) ? r.avisos.slice(0, 6) : [];
        return { ok: true, resumo: avisos.length ? tp('system.ia.app.avisosImunidade', avisos.length) : t('system.ia.app.semAvisos'), dados: { avisos } };
      }
    },
    {
      name: 'rede_diagnosticar', classe: 'leitura',
      description: 'Diagnostica a rede deste PC (DNS, gateway, perda e latência) sem mudar nada.',
      params: { properties: {} },
      async run() {
        if (!has(rede, 'diagnose')) return none('rede');
        const r = await rede.diagnose();
        return { ok: true, resumo: String(r?.summary || t('system.ia.app.redeFeita')).slice(0, 200), dados: { problemas: r?.problems ?? null, avisos: r?.warnings ?? null } };
      }
    },
    {
      name: 'biblioteca_resumo', classe: 'leitura',
      description: 'Conta os jogos da Biblioteca por loja.',
      params: { properties: {} },
      async run() {
        if (!has(biblioteca, 'list')) return none('biblioteca');
        const games = await biblioteca.list() || [];
        const porLoja = {};
        for (const g of Array.isArray(games) ? games : []) { const k = String(g?.store || g?.source || 'outra').slice(0, 20); porLoja[k] = (porLoja[k] || 0) + 1; }
        return { ok: true, resumo: tp('system.ia.app.jogos', games.length || 0), dados: { porLoja } };
      }
    },
    {
      name: 'otimizador_propostas', classe: 'leitura',
      description: 'Lista as propostas de otimização do Cortex e o que já foi provado neste PC.',
      params: { properties: {} },
      async run() {
        if (!has(cortex, 'proposals')) return none('otimizador');
        const items = ((await cortex.proposals())?.items || []).slice(0, 8).map((p) => ({ titulo: String(p.title || '').slice(0, 80), status: p.status }));
        return { ok: true, resumo: items.length ? tp('system.ia.app.propostas', items.length) : t('system.ia.app.semPropostas'), dados: { propostas: items } };
      }
    },
    {
      name: 'sync_estado', classe: 'leitura',
      description: 'Lê o estado do Sync 2.0 (cofre, PCs, último envio) sem mudar nada.',
      params: { properties: {} },
      async run() {
        if (!has(sync, 'status')) return none('sync');
        const s = await sync.status() || {};
        const ligado = typeof s.vault === 'string' && s.vault !== 'sem-cofre';
        return { ok: true, resumo: !ligado ? t('system.ia.app.syncDesligado') : t(s.unlocked === false ? 'system.ia.app.syncFechado' : s.lastError ? 'system.ia.app.syncComErro' : 'system.ia.app.syncLigado'), dados: { cofre: s.vault || null, pendentes: s.queue?.pendingRecords ?? null, ultimoSync: s.lastSyncAt || null } };
      }
    },
    {
      name: 'conexoes_estado', classe: 'leitura',
      description: 'Diz quais provedores de IA estão conectados (nenhuma chave sai daqui).',
      params: { properties: {} },
      async run() {
        if (!has(conexoes, 'state')) return none('conexoes');
        const s = await conexoes.state() || {};
        const ligados = (Array.isArray(s.providers) ? s.providers : []).filter((p) => p && p.connected).map((p) => String(p.id).slice(0, 20));
        for (const p of Array.isArray(s.paidKeys) ? s.paidKeys : []) if (p && p.connected) ligados.push(t('system.ia.app.pago', { nome: String(p.id).slice(0, 20) }));
        if (s.connected && !ligados.includes('openrouter')) ligados.unshift('openrouter');
        return { ok: true, resumo: ligados.length ? t('system.ia.app.iasLigadas', { nomes: fmtList(ligados) }) : t('system.ia.app.semIa'), dados: { ligados } };
      }
    }
  ];
}

module.exports = { AREAS, BENCHES, createAppTools };
