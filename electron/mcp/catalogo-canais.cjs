/*
 * Catálogo dos canais internos do Nexo para a IA (0.11.18, fatia 18.5c): todo canal da tela (registerIpcHandler) está
 * aqui, debaixo de uma das 12 meta-ferramentas e com o que ele pode causar. É por este catálogo que o tools.discover
 * responde "o que o Nexo sabe fazer" e que a IA descobre o que só a pessoa faz pela tela.
 *
 * Estar aqui NÃO deixa a IA chamar o canal: ela só chama as ações de acoes.cjs, cada uma com schema. O modo de cada
 * canal vira as anotações do MCP (policy-engine.cjs):
 *   le       só lê                                     pessoal  só lê, mas traz dado da pessoa
 *   muda     muda com volta                            apaga    muda sistema, dado ou arquivo: sempre com a pessoa
 *   mundo    abre ou busca algo fora do PC             segredo  contas e chaves: nem o nome aparece para a IA
 *
 * Canal novo entra aqui: sem ele, tests/mcp-registro.test.cjs falha, e o motor trata o canal como o pior caso.
 */
'use strict';

const META = {
  'app.navigate': { titulo: 'abrir uma parte do Nexo na tela', area: 'inicio', canais: {
    le: 'app:info app:copy-text',
    mundo: 'app:open-doc app:open-link app:open-store-url app:open-vendor app:openSupportLink conversa:open-link cortex:open-fonte system:open-settings system:task-manager',
    muda: 'window:close window:minimize window:toggle-maximize'
  } },
  'app.settings': { titulo: 'ajustes, permissão e modos do Cortex, Sync e conexões', area: 'ajustes', canais: {
    le: 'settings:get privacy:get i18n:load wallpaper:get cloud:status cortex:settings cortex:solo-state utility:status ia:get ia:raio-x ia:sentido ia:sentido-aquecer presence:update',
    pessoal: 'cloud:devices connections:get',
    muda: 'settings:set privacy:set i18n:set-locale wallpaper:set wallpaper:reset cortex:set-settings cortex:solo-allow cortex:arm-extremo discord:set cloud:set cloud:telemetry ia:dismiss-change ia:sentido-cancelar ia:sentido-remover ia:set-byok ia:set-paid',
    mundo: 'updates:check updates:download ia:descobrir ia:perfilar ia:sentido-baixar ia:refresh-models ia:test integrations:import',
    apaga: 'updates:install app:uninstall cloud:pull cloud:push cloud:send-errors',
    segredo: 'account:get account:import-config account:sign-in account:sign-out cloud:admin cloud:connect cloud:delete-remote cloud:disconnect cloud:forget ia:connect ia:disconnect ia:disconnect-groq ia:disconnect-provider ia:set-groq-key ia:set-key ia:set-provider-key steam:connect steam:disconnect steam:set-key steam:sign-in xbox:sign-in xbox:sign-out'
  } },
  'cortex.investigate': { titulo: 'investigações, testes e propostas do Cortex', area: 'investigacoes', canais: {
    le: 'mente:abrir mente:agora mente:fechar cortex:list cortex:get cortex:stats cortex:views cortex:proposals cortex:rhythm cortex:repouso cortex:jornal cortex:convites cortex:health analysis:deep-last analysis:usb-ports analysis:deep-status',
    mundo: 'cortex:discoveries',
    muda: 'cortex:approve cortex:deny cortex:test-now cortex:cancel-active mente:cancelar cortex:convite cortex:jornal-lido cortex:colateral cortex:event cortex:minute cortex:quick cortex:travou-agora analysis:deep-run analysis:deep-cancel',
    apaga: 'cortex:reboot-plan reboot:start reboot:restart reboot:continue'
  } },
  'lab.benchmark': { titulo: 'medições, laboratório e FPS', area: 'laboratorio', canais: {
    le: 'bench:cpu bench:local bench:cancel lab:status lab:preflight lab:cancel fps:status reboot:status',
    muda: 'lab:run lab:recover fps:choose fps:clear fps:start fps:stop reboot:ack reboot:cancel reboot:abort-restart',
    apaga: 'lab:adopt lab:desfazer fps:access fps:service-grant cortex:lab-restart'
  } },
  'drivers.inspect': { titulo: 'drivers deste PC', area: 'drivers', canais: {
    le: 'drivers:scan drivers:seals drivers:needs-key drivers:backups drivers:downloads drivers:icons',
    mundo: 'drivers:download drivers:open-backup drivers:show-file',
    muda: 'drivers:backup drivers:cancel drivers:continue drivers:procurar',
    apaga: 'drivers:install drivers:restore-backup drivers:go-back drivers:forget-previous'
  } },
  'sessions.query': { titulo: 'sessões gravadas e jogos da Biblioteca', area: 'sessoes', canais: {
    le: 'session:probe-test watch:current pecas-linux:estado',
    pessoal: 'cortex:session-get cortex:sessions-page games:list',
    muda: 'cortex:session session:probe-start session:probe-stop session:sample games:add games:set-cover games:remove-manual',
    apaga: 'pecas-linux:ligar',
    mundo: 'games:details games:fetch-art games:launch games:reveal games:scan'
  } },
  'health.maintain': { titulo: 'saúde do PC: rede, SSD, unidades, limpeza, inicialização', area: 'saude', canais: {
    le: 'perfil-jogo:ver perfil-jogo:plano jogo-aberto:ver memoria:ver ventoinhas:ver silencio:ver rede-linux:ver criadores:ver consertos:ver som:ver tela:ver usb:ver scan:run cleanup:preview cleanup:scan drives:list power:list net:diagnose imunidade:scan imunidade:forja detect:vanguard opt:plan opt:status opt:runs opt:after-boot adiados:ver guardiao:ver sensors:service-status system:facts system:tier system:power-source system:reboot-info',
    pessoal: 'startup:list inicio:ver opt:games',
    muda: 'power:set som:reiniciar som:microfone tela:trocar tela:responder usb:reiniciar silencio:guardar perfil-jogo:guardar opt:cancel opt:revert imunidade:adiar imunidade:desfazer guardiao:diario inicio:testar',
    mundo: 'net:carga net:carga-parar',
    apaga: 'rede-linux:testar rede-linux:desfazer scan:apply cleanup:run criadores:limpar drives:optimize net:fix imunidade:limpar-shader consertos:windows detect:vanguard-fix opt:run opt:fix opt:after-boot-run adiados:resolver guardiao:resolver inicio:tirar sensors:service-install system:repair system:memtest system:restart system:restart-abort'
  } },
  'jarvis.pc': { titulo: 'programas, sites, pastas, som, brilho e energia do PC', area: 'conversa', canais: {
    pessoal: 'system:top-processes'
  } },
  'forge.manage': { titulo: 'ferramentas que o Cortex pediu para usar', area: 'laboratorio', canais: {
    le: 'cortex:tool-ask', apaga: 'cortex:tool-answer'
  } },
  'memory.query': { titulo: 'o que o Nexo guardou: travadas, erros, cópias e laboratório', area: 'saude', canais: {
    le: 'copies:list cortex:incidente cortex:incidentes cortex:lab-memory log:list',
    pessoal: 'conversa:get conversa:preview',
    mundo: 'copies:open-folder log:open-folder log:report conversa:send',
    muda: 'conversa:acao conversa:cancel conversa:model conversa:new conversa:pin conversa:ponto conversa:rate conversa:rename cortex:import-legacy cortex:migrate-lab cortex:migrate-sessions log:crumb',
    apaga: 'conversa:delete conversa:export cortex:export cortex:incidente-exportar log:clear log:export'
  } },
  'ui.inspect_state': { titulo: 'o que está aberto e rodando no Nexo agora', area: 'inicio', canais: {
    le: 'window:get-state app:self-metrics sensors:snapshot system:snapshot'
  } },
  'tools.discover': { titulo: 'detalhes e schemas das outras ferramentas', area: 'conversa', canais: {} }
};

/** canal -> { meta, modo } */
const CANAIS = new Map();
for (const [meta, { canais }] of Object.entries(META)) {
  for (const [modo, nomes] of Object.entries(canais)) for (const canal of nomes.split(' ')) CANAIS.set(canal, { meta, modo });
}

/** Os canais de uma meta-ferramenta que a IA pode conhecer pelo nome (contas e chaves ficam de fora). */
function visiveis(meta) {
  return [...CANAIS].filter(([, c]) => c.meta === meta && c.modo !== 'segredo').map(([canal, c]) => ({ canal, modo: c.modo }));
}

module.exports = { CANAIS, META, visiveis };
