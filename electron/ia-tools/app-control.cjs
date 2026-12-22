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
const BENCHES = {
  'cpu-single': { kind: 'cpu', mode: 'single', ms: 800 }, 'cpu-multi': { kind: 'cpu', mode: 'multi', ms: 800 }, 'cpu-burst': { kind: 'cpu', mode: 'burst', ms: 800 },
  memoria: { kind: 'local', mode: 'memory', ms: 800 }, disco: { kind: 'local', mode: 'disk', ms: 800 }
};
const PERMISSOES = ['observar', 'pedir', 'sozinho'];

const fixed = (v, n = 2) => (Number.isFinite(v) ? Number(v.toFixed(n)) : null);
const none = (what) => ({ ok: false, resumo: `${what} não está disponível nesta versão do Nexo. Nada mudou.` });

function createAppTools(deps = {}) {
  const { cortex, bench, imunidade, rede, biblioteca, sync, conexoes } = deps;
  const has = (obj, ...fns) => Boolean(obj) && fns.every((f) => typeof obj[f] === 'function');

  return [
    {
      name: 'app_abrir', classe: 'leitura',
      description: 'Abre uma parte do Nexo na tela (sala do Cortex, página ou painel de ajustes).',
      params: { properties: { area: { type: 'string', enum: Object.keys(AREAS) } }, required: ['area'] },
      async run({ area }) { return { ok: true, resumo: `Abri ${area}.`, navegar: { area, ...AREAS[area] } }; }
    },
    {
      name: 'cortex_estado', classe: 'leitura',
      description: 'Lê o estado do Cortex: permissão, modos, investigações abertas e o que está testando agora.',
      params: { properties: {} },
      async run() {
        if (!has(cortex, 'settings', 'stats', 'list')) return none('O controle do Cortex');
        const [s, stats, list] = await Promise.all([cortex.settings(), cortex.stats(), cortex.list({ limit: 20 })]);
        const abertas = (Array.isArray(list) ? list : []).filter((i) => i && i.status !== 'concluida').slice(0, 8).map((i) => ({ inv: i.inv, sintoma: i.symptom, status: i.status }));
        const dados = { permissao: s?.permission, testarComUso: s?.emUso === true, semInterrupcoes: s?.semInterrupcoes?.on === true, provadas: stats?.provadas ?? null, abertas };
        return { ok: true, resumo: `Cortex em "${dados.permissao}", ${abertas.length} investigação(ões) aberta(s).`, dados };
      }
    },
    {
      name: 'cortex_permissao', classe: 'destrutiva',
      description: 'Muda quanto o Cortex pode agir sozinho: observar (nunca mexe), pedir (pergunta antes) ou sozinho (testa ajustes de risco baixo).',
      params: { properties: { permissao: { type: 'string', enum: PERMISSOES } }, required: ['permissao'] },
      async run({ permissao }) {
        if (!has(cortex, 'settings', 'setSettings')) return none('O controle do Cortex');
        const before = (await cortex.settings())?.permission;
        if (before === permissao) return { ok: true, resumo: `O Cortex já estava em "${permissao}".` };
        const out = await cortex.setSettings({ permission: permissao });
        if (!out?.ok) return { ok: false, resumo: `O Cortex não aceitou: ${out?.reason || 'tente pela página do Cortex.'}` };
        return { ok: true, resumo: `Permissão do Cortex: de "${before}" para "${permissao}".`, undo: PERMISSOES.includes(before) ? { permissao: before } : null };
      },
      async undo(args) { return this.run(args); }
    },
    {
      name: 'cortex_modos', classe: 'reversivel',
      description: 'Liga ou desliga os modos do Cortex: testarComUso (testa mesmo com a pessoa no PC) e semInterrupcoes (não chama atenção sozinho).',
      params: { properties: { testarComUso: { type: 'boolean' }, semInterrupcoes: { type: 'boolean' } } },
      async run(args) {
        if (!has(cortex, 'settings', 'setSettings')) return none('O controle do Cortex');
        if (args.testarComUso === undefined && args.semInterrupcoes === undefined) return { ok: false, resumo: 'Nenhum modo pedido. Nada mudou.' };
        const s = await cortex.settings();
        if (args.testarComUso === true && s?.permission === 'observar') return { ok: false, resumo: 'No "Só observar" o Cortex não testa. Mude a permissão antes (cortex_permissao).' };
        const before = { testarComUso: s?.emUso === true, semInterrupcoes: s?.semInterrupcoes?.on === true };
        const patch = {};
        if (typeof args.testarComUso === 'boolean') patch.emUso = args.testarComUso;
        if (typeof args.semInterrupcoes === 'boolean') patch.semInterrupcoes = args.semInterrupcoes;
        const out = await cortex.setSettings(patch);
        if (!out?.ok) return { ok: false, resumo: `O Cortex não aceitou: ${out?.reason || 'tente pela página do Cortex.'}` };
        const undo = {};
        if ('emUso' in patch) undo.testarComUso = before.testarComUso;
        if ('semInterrupcoes' in patch) undo.semInterrupcoes = before.semInterrupcoes;
        const partes = [...('emUso' in patch ? [`testar com você no PC ${patch.emUso ? 'ligado' : 'desligado'}`] : []), ...('semInterrupcoes' in patch ? [`sem interrupções ${patch.semInterrupcoes ? 'ligado' : 'desligado'}`] : [])];
        return { ok: true, resumo: `Pronto: ${partes.join(' e ')}.`, undo };
      },
      async undo(args) { return this.run(args); }
    },
    {
      name: 'cortex_testar_agora', classe: 'reversivel',
      description: 'Roda já o passo que espera numa investigação (o ajuste testado volta ao original no fim). Sem inv: a única que espera.',
      params: { properties: { inv: { type: 'integer', minimum: 1, maximum: 1e9 } } },
      async run({ inv }) {
        if (!has(cortex, 'list', 'testNow')) return none('O "Testar agora"');
        const waiting = (await cortex.list({ limit: 50 }) || []).filter((i) => i?.status === 'aguardando');
        const target = inv ? waiting.find((i) => i.inv === inv) : waiting.length === 1 ? waiting[0] : null;
        if (!target) return { ok: false, resumo: waiting.length > 1 ? `Há ${waiting.length} pedidos esperando (${waiting.slice(0, 5).map((i) => `#${i.inv}`).join(', ')}); diga qual.` : 'Não há pedido de teste esperando.' };
        const out = await cortex.testNow(target.inv);
        if (!out?.ok) return { ok: false, resumo: `Não iniciei: ${out?.reason || 'as travas de segurança recusaram.'}` };
        return { ok: true, resumo: `Rodei o próximo passo da investigação #${target.inv}. O ajuste testado voltou ao original.`, dados: { inv: target.inv, status: out.status || null } };
      }
    },
    {
      name: 'cortex_parar', classe: 'leitura',
      description: 'Interrompe o teste ou a análise que o Cortex estiver rodando agora (nada fica mudado).',
      params: { properties: {} },
      async run() {
        if (!has(cortex, 'cancelActive')) return none('Parar o Cortex');
        const ok = (await cortex.cancelActive()) === true;
        return { ok: true, resumo: ok ? 'Interrompi o trabalho do Cortex; o que estava em teste voltou ao original.' : 'O Cortex não estava rodando nada.' };
      }
    },
    {
      name: 'lab_medir', classe: 'leitura',
      description: 'Mede agora, por menos de 1 s: cpu-single, cpu-multi, cpu-burst, memoria (latência) ou disco (gravação aleatória, arquivo temporário de 4 MiB).',
      params: { properties: { teste: { type: 'string', enum: Object.keys(BENCHES) } }, required: ['teste'] },
      async run({ teste }) {
        const b = BENCHES[teste];
        if (!has(bench, b.kind)) return none('A medição local');
        if (typeof bench.busy === 'function' && await bench.busy()) return { ok: false, resumo: 'Já tem um teste ou o laboratório medindo agora; tento quando terminar.' };
        const r = await bench[b.kind](b.mode, b.ms);
        if (b.mode === 'memory') {
          const reads = Number(r?.detail?.readsPerUs);
          if (!(reads > 0)) return { ok: false, resumo: 'A medição de memória terminou sem um resultado válido.' };
          return { ok: true, resumo: `Memória: ${fixed(reads)} leituras dependentes por µs.`, medido: { valor: fixed(reads), unidade: 'leituras/µs' } };
        }
        if (b.mode === 'disk') {
          const p50 = Number(r?.detail?.p50);
          if (!(p50 >= 0) || !(r?.detail?.samples > 0)) return { ok: false, resumo: 'A medição de disco terminou sem um resultado válido.' };
          return { ok: true, resumo: `Disco: mediana de ${Math.round(p50)} µs por gravação aleatória.`, medido: { valor: Math.round(p50), unidade: 'µs (mediana)' } };
        }
        if (!(r?.mopsPerSec > 0)) return { ok: false, resumo: 'A medição de CPU terminou sem um resultado válido.' };
        return { ok: true, resumo: `CPU (${b.mode}): ${fixed(r.mopsPerSec)} M operações/s em ${r.threads} thread(s).`, medido: { valor: fixed(r.mopsPerSec), unidade: 'M op/s' } };
      }
    },
    {
      name: 'imunidade_verificar', classe: 'leitura',
      description: 'Roda a verificação da Imunidade (SSD, telas azuis, drivers) e devolve os avisos.',
      params: { properties: {} },
      async run() {
        if (!has(imunidade, 'scan')) return none('A Imunidade');
        const r = await imunidade.scan();
        const avisos = Array.isArray(r?.avisos) ? r.avisos.slice(0, 6) : [];
        return { ok: true, resumo: avisos.length ? `${avisos.length} aviso(s) da Imunidade.` : 'A Imunidade não achou nada para avisar.', dados: { avisos } };
      }
    },
    {
      name: 'rede_diagnosticar', classe: 'leitura',
      description: 'Diagnostica a rede deste PC (DNS, gateway, perda e latência) sem mudar nada.',
      params: { properties: {} },
      async run() {
        if (!has(rede, 'diagnose')) return none('O doutor da rede');
        const r = await rede.diagnose();
        return { ok: true, resumo: String(r?.summary || 'Diagnóstico feito.').slice(0, 200), dados: { problemas: r?.problems ?? null, avisos: r?.warnings ?? null } };
      }
    },
    {
      name: 'biblioteca_resumo', classe: 'leitura',
      description: 'Conta os jogos da Biblioteca por loja.',
      params: { properties: {} },
      async run() {
        if (!has(biblioteca, 'list')) return none('A Biblioteca');
        const games = await biblioteca.list() || [];
        const porLoja = {};
        for (const g of Array.isArray(games) ? games : []) { const k = String(g?.store || g?.source || 'outra').slice(0, 20); porLoja[k] = (porLoja[k] || 0) + 1; }
        return { ok: true, resumo: `${games.length || 0} jogo(s) na Biblioteca.`, dados: { porLoja } };
      }
    },
    {
      name: 'otimizador_propostas', classe: 'leitura',
      description: 'Lista as propostas de otimização do Cortex e o que já foi provado neste PC.',
      params: { properties: {} },
      async run() {
        if (!has(cortex, 'proposals')) return none('O otimizador');
        const items = ((await cortex.proposals())?.items || []).slice(0, 8).map((p) => ({ titulo: String(p.title || '').slice(0, 80), status: p.status }));
        return { ok: true, resumo: items.length ? `${items.length} proposta(s).` : 'Nenhuma proposta agora.', dados: { propostas: items } };
      }
    },
    {
      name: 'sync_estado', classe: 'leitura',
      description: 'Lê o estado do Sync 2.0 (cofre, PCs, último envio) sem mudar nada.',
      params: { properties: {} },
      async run() {
        if (!has(sync, 'status')) return none('O Sync');
        const s = await sync.status() || {};
        const ligado = typeof s.vault === 'string' && s.vault !== 'sem-cofre';
        return { ok: true, resumo: ligado ? `Sync 2.0 com o cofre ${s.vault}${s.lastError ? '; o último envio deu erro' : ''}.` : 'O Sync 2.0 ainda não foi ligado neste PC.', dados: { cofre: s.vault || null, pendentes: s.queue?.pendingRecords ?? null, ultimoSync: s.lastSyncAt || null } };
      }
    },
    {
      name: 'conexoes_estado', classe: 'leitura',
      description: 'Diz quais provedores de IA estão conectados (nenhuma chave sai daqui).',
      params: { properties: {} },
      async run() {
        if (!has(conexoes, 'state')) return none('As conexões');
        const s = await conexoes.state() || {};
        const ligados = (Array.isArray(s.providers) ? s.providers : []).filter((p) => p && p.connected).map((p) => String(p.id).slice(0, 20));
        for (const p of Array.isArray(s.paidKeys) ? s.paidKeys : []) if (p && p.connected) ligados.push(`${String(p.id).slice(0, 20)} (pago)`);
        if (s.connected && !ligados.includes('openrouter')) ligados.unshift('openrouter');
        return { ok: true, resumo: ligados.length ? `IAs conectadas: ${ligados.join(', ')}.` : 'Nenhuma IA conectada.', dados: { ligados } };
      }
    }
  ];
}

module.exports = { AREAS, BENCHES, createAppTools };
