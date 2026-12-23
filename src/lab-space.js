/*
 * Espaço de ajustes do laboratório (Windows; no fim, o pequeno espaço do Linux). Catálogo FECHADO: o motor só aplica o que está aqui, e o adaptador do
 * Windows ainda corta tudo o que o próprio PC não expõe ou não aceita (faixa e índices lidos do powercfg /qh).
 *
 * Cada ajuste vive num plano de energia: no laboratório, num CLONE temporário que é apagado no fim. Por isso todos são
 * reversíveis na hora, sem reiniciar. GUIDs conferidos na lista oficial de opções de gerenciamento de energia do
 * processador (Microsoft Learn) e nos subgrupos de disco, NVMe e PCI Express do Windows.
 *
 * values: na ordem do mais promissor para o menos (o motor testa primeiro o começo da lista).
 * affects: quais testes medem o efeito (single, multi, burst, latency, disk). Sem teste que meça, o ajuste fica de fora.
 * risk: baixo | moderado | alto. "alto" só entra quando a pessoa escolhe "Tudo, inclusive alto".
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoLabSpace = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const { t } = typeof module === 'object' && module.exports ? require('./i18n.js') : self.NexoI18n;
  const PROC = '54533251-82be-4824-96c1-47b60b740d00';
  const DISK = '0012ee47-9041-4b5d-9b77-535fba8b1442';
  const PCIE = '501a4d13-42af-4429-9fd1-a8218c268e20';

  const GROUPS = {
    desempenho: { get label() { return t('lab.espaco.motorDesempenho'); }, get hint() { return t('lab.espaco.comoWindowsSobeDesceFrequencia'); } },
    turbo: { get label() { return t('lab.espaco.turbo'); }, get hint() { return t('lab.espaco.quandoQuantoProcessadorPassaFrequencia'); } },
    nucleos: { get label() { return t('lab.espaco.estacionamentoNucleos'); }, get hint() { return t('lab.espaco.quantosNucleosFicamAcordadosQuao'); } },
    resposta: { get label() { return t('lab.espaco.sensibilidadeLatencia'); }, get hint() { return t('lab.espaco.windowsFazQuandoProgramaAvisa'); } },
    ocioso: { get label() { return t('lab.espaco.estadosOciososCStates'); }, get hint() { return t('lab.espaco.quantoProcessadorDormeEntreTarefa'); } },
    hibrido: { get label() { return t('lab.espaco.nucleosHibridosP'); }, get hint() { return t('lab.espaco.processadoresNucleosDesempenhoEficienciaQuem'); } },
    termico: { get label() { return t('lab.espaco.termico'); }, get hint() { return t('lab.espaco.vemPrimeiroQuandoEsquentaVentilacao'); } },
    armazenamento: { get label() { return t('lab.espaco.armazenamentoSataNvme'); }, get hint() { return t('lab.espaco.economiaEnergiaDiscosEntrarRepouso'); } },
    barramento: { label: 'PCI Express', get hint() { return t('lab.espaco.economiaEnergiaBarramentoOndeFicam'); } },
    rede: { get label() { return t('lab.espaco.rede'); }, get hint() { return t('lab.espaco.economiaEnergiaAdaptadorSemFio'); } },
    memoria: { get label() { return t('lab.espaco.linuxMemoriaGrupo'); }, get hint() { return t('lab.espaco.linuxMemoriaGrupoQue'); } }
  };

  const CPU = ['single', 'multi', 'burst', 'frames'];
  const RESP = ['burst', 'latency', 'frames', 'single'];
  const IDLE = ['latency', 'timer', 'frames', 'burst', 'memory'];
  const AMD_SLIDER = 'c763b4ec-0e50-4b6b-9bed-2b92a6ee884e';
  const WIFI = '19cbb8fa-5279-450e-9fac-8a3d5fedd0c1';
  const BOOST = { get 0() { return t('lab.espaco.desativado'); }, get 1() { return t('lab.espaco.ativado'); }, get 2() { return t('lab.espaco.agressivo'); }, get 3() { return t('lab.espaco.eficiente'); }, get 4() { return t('lab.espaco.eficienteAgressivo'); }, get 5() { return t('lab.espaco.agressivoGarantido'); }, get 6() { return t('lab.espaco.eficienteAgressivoGarantido'); } };
  const INC = { get 0() { return t('lab.espaco.ideal'); }, get 1() { return t('lab.espaco.degrauUnico'); }, get 2() { return t('lab.espaco.fogueteDiretoMaximo'); }, get 3() { return t('lab.espaco.idealAgressiva'); } };
  const DEC = { get 0() { return t('lab.espaco.ideal'); }, get 1() { return t('lab.espaco.degrauUnico'); }, get 2() { return t('lab.espaco.quedaTotal'); } };
  const PARK = { get 0() { return t('lab.espaco.ideal'); }, get 1() { return t('lab.espaco.nucleoVez'); }, get 2() { return t('lab.espaco.todosVez'); } };
  const ONOFF = { get 0() { return t('lab.espaco.desligado'); }, get 1() { return t('lab.espaco.ligado'); } };
  const SCHED = { get 0() { return t('lab.espaco.todosNucleos'); }, get 1() { return t('lab.espaco.nucleosDesempenho'); }, get 2() { return t('lab.espaco.preferirDesempenho'); }, get 3() { return t('lab.espaco.nucleosEficiencia'); }, get 4() { return t('lab.espaco.preferirEficiencia'); }, get 5() { return t('lab.espaco.automatico'); } };
  const HETERO = { get 0() { return t('lab.espaco.politica0'); }, get 1() { return t('lab.espaco.politica1'); }, get 2() { return t('lab.espaco.politica2'); }, get 3() { return t('lab.espaco.politica3'); }, get 4() { return t('lab.espaco.politica4'); } };

  // Atalho: ajuste do processador por GUID.
  // Os textos são getters (acompanham o idioma da tela): por isso `extra` entra pela descrição, e não com `...extra`.
  const p = (id, group, setting, guid, label, values, extra = {}) => Object.defineProperties({
    id, group, sub: 'SUB_PROCESSOR', subGuid: PROC, setting, guid, get label() { return label(); }, values, risk: 'baixo', novelty: 'raro', hidden: true, affects: CPU
  }, Object.getOwnPropertyDescriptors(extra));

  const SPACE = [
    /* Os sete originais usam o apelido do powercfg (SUB_PROCESSOR/PERFEPP...): compatível com versões antigas. */
    { id: 'perfepp', group: 'desempenho', alias: true, sub: 'SUB_PROCESSOR', subGuid: PROC, setting: 'PERFEPP', guid: '36687f9e-e3a5-4dbf-b1dc-15eb381c6863', get label() { return t('lab.espaco.preferenciaDesempenhoEnergeticoEpp'); }, values: [0, 5, 10, 15, 20, 25, 33, 40, 50, 60, 75, 85], unit: '%', risk: 'baixo', novelty: 'pouco-conhecido', hidden: true, affects: [...CPU, 'memory'],
      get what() { return t('lab.espaco.dizProcessadorQuantoPriorizarDesempenho'); } },
    { id: 'boostmode', group: 'turbo', alias: true, sub: 'SUB_PROCESSOR', subGuid: PROC, setting: 'PERFBOOSTMODE', guid: 'be337238-0d82-4146-a960-4f3749d470c7', get label() { return t('lab.espaco.modoAceleracaoBoost'); }, values: [2, 5, 4, 6, 3, 1, 0], risk: 'moderado', novelty: 'pouco-conhecido', hidden: true, affects: CPU, names: BOOST,
      get what() { return t('lab.espaco.comoProcessadorUsaTurboAcima'); } },
    { id: 'minstate', group: 'desempenho', alias: true, sub: 'SUB_PROCESSOR', subGuid: PROC, setting: 'PROCTHROTTLEMIN', guid: '893dee8e-2bef-41e0-89c6-b55d0929964c', get label() { return t('lab.espaco.estadoMinimoProcessador'); }, values: [100, 90, 75, 60, 50, 40, 25, 10, 5, 0], unit: '%', risk: 'baixo', novelty: 'conhecido', hidden: false, affects: [...RESP, 'timer'],
      get what() { return t('lab.espaco.pisoDesempenhoProcessadorPisoAlto'); } },
    { id: 'mincores', group: 'nucleos', alias: true, sub: 'SUB_PROCESSOR', subGuid: PROC, setting: 'CPMINCORES', guid: '0cc5b647-c1df-4637-891a-dec35c318583', get label() { return t('lab.espaco.minimoNucleosNaoEstacionados'); }, values: [100, 90, 75, 60, 50, 40, 25, 10, 0], unit: '%', risk: 'baixo', novelty: 'pouco-conhecido', hidden: true, affects: ['multi', 'burst', 'latency'],
      get what() { return t('lab.espaco.quantosNucleosFicamSempreAcordados'); } },
    { id: 'incpol', group: 'desempenho', alias: true, sub: 'SUB_PROCESSOR', subGuid: PROC, setting: 'PERFINCPOL', guid: '465e1f50-b610-473a-ab58-00d1077dc418', get label() { return t('lab.espaco.politicaAumentoDesempenho'); }, values: [2, 3, 1, 0], risk: 'baixo', novelty: 'pouco-conhecido', hidden: true, affects: RESP, names: INC,
      get what() { return t('lab.espaco.comoWindowsSobeFrequenciaQuando'); } },
    { id: 'boostpol', group: 'turbo', alias: true, sub: 'SUB_PROCESSOR', subGuid: PROC, setting: 'PERFBOOSTPOL', guid: '45bcc044-d885-43e2-8605-ee0ec6e96b59', get label() { return t('lab.espaco.politicaTurbo'); }, values: [100, 90, 80, 70, 60, 50, 40, 20, 0], unit: '%', risk: 'baixo', novelty: 'pouco-conhecido', hidden: true, affects: CPU,
      get what() { return t('lab.espaco.quantoWindowsInsisteTurboProcessadores'); } },
    { id: 'cooling', group: 'termico', alias: true, sub: 'SUB_PROCESSOR', subGuid: PROC, setting: 'SYSCOOLPOL', guid: '94d3a615-a899-4ac5-ae2b-e4d8f634367f', get label() { return t('lab.espaco.politicaResfriamento'); }, values: [1, 0], risk: 'baixo', novelty: 'conhecido', hidden: false, affects: ['multi', 'single'],
      names: { get 0() { return t('lab.espaco.passivaReduzVelocidadeAntes'); }, get 1() { return t('lab.espaco.ativaAceleraVentoinhasAntes'); } },
      get what() { return t('lab.espaco.esquentarWindowsPrimeiroReduzVelocidade'); } },

    /* Motor de desempenho (P-states) */
    p('maxstate', 'desempenho', 'PROCTHROTTLEMAX', 'bc5038f7-23e0-4960-96da-33abaf5935ec', () => t('lab.espaco.estadoMaximoProcessador'), [100, 99, 98, 95, 90, 85, 80, 70], { unit: '%', novelty: 'conhecido', hidden: false,
      get what() { return t('lab.espaco.tetoDesempenhoMuitosProcessadores99'); } }),
    p('decpol', 'desempenho', 'PERFDECPOL', '40fbefc7-2e9d-4d25-a185-0cfd8574bac6', () => t('lab.espaco.politicaReducaoDesempenho'), [1, 0, 2], { names: DEC, affects: RESP,
      get what() { return t('lab.espaco.comoFrequenciaCaiQuandoCarga'); } }),
    p('incthr', 'desempenho', 'PERFINCTHRESHOLD', '06cadf0e-64ed-448a-8927-ce7bf90eb35d', () => t('lab.espaco.limiteAumentarDesempenho'), [10, 5, 15, 20, 30, 40, 50, 60, 75, 90], { unit: '%', affects: RESP,
      get what() { return t('lab.espaco.partirQuantoUsoWindowsDecide'); } }),
    p('decthr', 'desempenho', 'PERFDECTHRESHOLD', '12a0ab44-fe28-4fa9-b3bd-4b64f44960a6', () => t('lab.espaco.limiteReduzirDesempenho'), [5, 10, 15, 20, 30, 40, 50, 60], { unit: '%', affects: RESP,
      get what() { return t('lab.espaco.abaixoQuantoUsoWindowsDesce'); } }),
    p('inctime', 'desempenho', 'PERFINCTIME', '984cf492-3bed-4488-a8f9-4286c97bf5aa', () => t('lab.espaco.tempoAumentarDesempenho'), [1, 2, 3, 4, 5, 8], { unit: ` ${t('lab.espaco.intervaloS')}`, affects: RESP,
      get what() { return t('lab.espaco.quantasChecagensSeguidasCargaAlta'); } }),
    p('dectime', 'desempenho', 'PERFDECTIME', 'd8edeb9b-95cf-4f95-a73c-b061973693c8', () => t('lab.espaco.tempoReduzirDesempenho'), [10, 5, 15, 20, 8, 3, 2, 1], { unit: ` ${t('lab.espaco.intervaloS')}`, affects: RESP,
      get what() { return t('lab.espaco.quantasChecagensSeguidasCargaBaixa'); } }),
    p('perfcheck', 'desempenho', 'PERFCHECK', '4d2b0152-7d5c-498b-88e2-34345392a2c5', () => t('lab.espaco.intervaloChecagemDesempenho'), [5, 10, 1, 2, 8, 15, 20, 30, 50, 100], { unit: ' ms', max: 5000, affects: RESP,
      get what() { return t('lab.espaco.quantoQuantoTempoWindowsReavalia'); } }),
    p('perfhistory', 'desempenho', 'PERFHISTORY', '7d24baa7-0b84-480f-840c-1b0743c00f5f', () => t('lab.espaco.historicoDesempenho'), [1, 2, 3, 4, 6, 8, 16, 32], { unit: ` ${t('lab.espaco.amostraS')}`, max: 128, affects: RESP,
      get what() { return t('lab.espaco.quantasChecagensWindowsUsaDecidir'); } }),
    p('autonomous', 'desempenho', 'PERFAUTONOMOUS', '8baa4a8a-14c6-4451-8e8b-14bdbd197537', () => t('lab.espaco.modoAutonomoProcessadorCppc'), [1, 0], { names: { get 0() { return t('lab.espaco.windowsDecideFrequencia'); }, get 1() { return t('lab.espaco.processadorDecideSozinho'); } }, novelty: 'pouco-conhecido',
      get what() { return t('lab.espaco.quemEscolheFrequenciaCadaInstante'); } }),
    p('autowindow', 'desempenho', 'PERFAUTONOMOUSWINDOW', 'cfeda3d0-7697-4566-a922-a9086cd49dfa', () => t('lab.espaco.janelaAtividadeModoAutonomo'), [1000, 500, 2000, 5000, 10000, 20000, 30000, 50000, 100000], { unit: ' µs', max: 1270000, affects: RESP,
      get what() { return t('lab.espaco.modoAutonomoPeriodoProcessadorOlha'); } }),
    p('dutycycling', 'desempenho', 'PERFDUTYCYCLING', '4e4450b3-6179-4e91-b8f1-5bb9938f81a1', () => t('lab.espaco.cicloTrabalhoProcessador'), [0, 1], { names: ONOFF,
      get what() { return t('lab.espaco.ligaDesligaRelogioProcessadorCiclos'); } }),
    p('throttling', 'desempenho', 'THROTTLING', '3b04d4fd-1cc7-4f23-ab1c-d1337819c4bb', () => t('lab.espaco.permitirEstadosLimitacaoTStates'), [0, 1], { names: { get 0() { return t('lab.espaco.naoPermitir'); }, get 1() { return t('lab.espaco.permitir'); } }, risk: 'moderado',
      get what() { return t('lab.espaco.estadosAntigosLimitacaoVelocidadeSem'); } }),

    /* Estacionamento de núcleos */
    p('maxcores', 'nucleos', 'CPMAXCORES', 'ea062031-0e34-4ff1-9b6d-eb1059334028', () => t('lab.espaco.maximoNucleosNaoEstacionados'), [100, 90, 75, 60, 50], { unit: '%', affects: ['multi', 'burst'],
      get what() { return t('lab.espaco.limiteNucleosAcordadosMesmoTempo'); } }),
    p('cpconcurrency', 'nucleos', 'CPCONCURRENCY', '2430ab6f-a520-44a2-9601-f7f23b5134b1', () => t('lab.espaco.limiteConcorrenciaEstacionamento'), [50, 40, 60, 70, 75, 80, 85, 90, 95, 98], { unit: '%', affects: ['multi', 'burst', 'latency'],
      get what() { return t('lab.espaco.quantoUsoSimultaneoFazWindows'); } }),
    p('cpheadroom', 'nucleos', 'CPHEADROOM', 'f735a673-2066-4f80-a0c5-ddee0cf1bf5d', () => t('lab.espaco.folgaConcorrenciaEstacionamento'), [10, 0, 5, 15, 25, 35, 50, 75], { unit: '%', affects: ['multi', 'burst', 'latency'],
      get what() { return t('lab.espaco.margemNucleosAcordadosAlemNecessario'); } }),
    p('cpdistribution', 'nucleos', 'CPDISTRIBUTION', '4bdaf4e9-d103-46d7-a5f0-6280121616ef', () => t('lab.espaco.limiteDistribuicaoEstacionamento'), [50, 40, 60, 75, 85, 90, 95], { unit: '%', affects: ['multi', 'burst'],
      get what() { return t('lab.espaco.quandoCargaEspalhadaEntreNucleos'); } }),
    p('cpoverutil', 'nucleos', 'CPOVERUTIL', '943c8cb6-6f93-4227-ad87-e9a3feec08d1', () => t('lab.espaco.limiteSobreusoEstacionamento'), [40, 30, 50, 60, 70, 85, 95], { unit: '%', affects: ['multi', 'burst'],
      get what() { return t('lab.espaco.partirQuantoUsoNucleoConsiderado'); } }),
    p('cpinctime', 'nucleos', 'CPINCREASETIME', '2ddd5a84-5a71-437e-912a-db0b8c788732', () => t('lab.espaco.tempoAcordarNucleos'), [1, 2, 3, 4, 6], { unit: ` ${t('lab.espaco.intervaloS')}`, affects: ['multi', 'burst', 'latency'],
      get what() { return t('lab.espaco.quantasChecagensAteAcordarMais'); } }),
    p('cpdectime', 'nucleos', 'CPDECREASETIME', 'dfd10d17-d5eb-45dd-877a-9a34ddd15c82', () => t('lab.espaco.tempoEstacionarNucleos'), [20, 30, 15, 10, 5, 2, 1], { unit: ` ${t('lab.espaco.intervaloS')}`, affects: ['multi', 'burst', 'latency'],
      get what() { return t('lab.espaco.quantasChecagensAteVoltarEstacionar'); } }),
    p('cpincpol', 'nucleos', 'CPINCREASEPOL', 'c7be0679-2817-4d69-9d02-519a537ed0c6', () => t('lab.espaco.politicaAcordarNucleos'), [2, 0, 1], { names: PARK, affects: ['multi', 'burst'],
      get what() { return t('lab.espaco.quantosNucleosAcordamCadaVez'); } }),
    p('cpdecpol', 'nucleos', 'CPDECREASEPOL', '71021b41-c749-4d21-be74-a00f335d582b', () => t('lab.espaco.politicaEstacionarNucleos'), [1, 0, 2], { names: PARK, affects: ['multi', 'burst'],
      get what() { return t('lab.espaco.quantosNucleosVoltamDormirCada'); } }),
    p('distributeutil', 'nucleos', 'DISTRIBUTEUTIL', 'e0007330-f589-42ed-a401-5ddb10e785d3', () => t('lab.espaco.distribuicaoUsoEntreNucleos'), [0, 1], { names: ONOFF, affects: ['multi', 'burst'],
      get what() { return t('lab.espaco.windowsConsideraUsoDistribuidoEntre'); } }),

    /* Sensibilidade à latência */
    p('latperf', 'resposta', 'LATENCYHINTPERF', '619b7505-003b-4e82-b7a6-4dd29c300971', () => t('lab.espaco.desempenhoAvisoLatencia'), [100, 99, 95, 90, 80, 75, 60, 50], { unit: '%', affects: RESP,
      get what() { return t('lab.espaco.quandoProgramaAvisaPrecisaResposta'); } }),
    p('latunpark', 'resposta', 'LATENCYHINTUNPARK', '616cdaa5-695e-4545-97ad-97dc2d1bdd88', () => t('lab.espaco.nucleosAcordadosAvisoLatencia'), [100, 75, 50, 25, 10], { unit: '%', affects: ['burst', 'latency', 'multi'],
      get what() { return t('lab.espaco.quantosNucleosWindowsAcordaQuando'); } }),

    /* Estados ociosos */
    p('idledisable', 'ocioso', 'IDLEDISABLE', '5d76a2ca-e8c0-402f-a133-2158492d58ad', () => t('lab.espaco.desativarEstadosOciosos'), [1, 0], { names: { get 0() { return t('lab.espaco.estadosOciososLigados'); }, get 1() { return t('lab.espaco.processadorNuncaDorme'); } }, risk: 'alto', affects: IDLE,
      get what() { return t('lab.espaco.impedeProcessadorDormirEntreTarefas'); } }),
    p('idlestatemax', 'ocioso', 'IDLESTATEMAX', '9943e905-9a30-4ec1-9b99-44dd3b76f7a2', () => t('lab.espaco.sonoMaisProfundoPermitido'), [1, 2, 3], { names: { get 0() { return t('lab.espaco.semLimite'); }, get 1() { return t('lab.espaco.soSonoLeveC1'); }, get 2() { return t('lab.espaco.ateC2'); }, get 3() { return t('lab.espaco.ateC3'); } }, risk: 'moderado', affects: IDLE,
      get what() { return t('lab.espaco.limitaQuaoFundoProcessadorDorme'); } }),
    p('idlepromote', 'ocioso', 'IDLEPROMOTE', '7b224883-b3cc-4d79-819f-8374152cbe7c', () => t('lab.espaco.limiteAprofundarSono'), [90, 95, 80, 70, 60, 50, 40, 30, 20], { unit: '%', affects: IDLE,
      get what() { return t('lab.espaco.quantoTempoOciosoPrecisoProcessador'); } }),
    p('idledemote', 'ocioso', 'IDLEDEMOTE', '4b92d758-5a24-4851-a470-815d78aee119', () => t('lab.espaco.limiteAliviarSono'), [60, 80, 50, 40, 30, 20, 10], { unit: '%', affects: IDLE,
      get what() { return t('lab.espaco.quandoProcessadorVoltaSonoMais'); } }),
    p('idlecheck', 'ocioso', 'IDLECHECK', 'c4581c31-89ab-4597-8e2b-9c9cab440e6b', () => t('lab.espaco.intervaloChecagemOcioso'), [5000, 10000, 500, 1000, 2000, 20000, 30000, 50000], { unit: ' µs', max: 200000, affects: IDLE,
      get what() { return t('lab.espaco.quantoQuantoTempoWindowsReavalia2'); } }),
    p('idlescaling', 'ocioso', 'IDLESCALING', '6c2993b0-8f48-481f-bcc6-00dd2742aa06', () => t('lab.espaco.escalaLimitesOcioso'), [0, 1], { names: ONOFF, affects: IDLE,
      get what() { return t('lab.espaco.limitesSonoMudamConformeCarga'); } }),

    p('cpperf', 'nucleos', 'CPPERF', '447235c7-6a8d-4cc0-8e24-9eaf70b96e2b', () => t('lab.espaco.desempenhoNucleosEstacionados'), [2, 0, 1], { names: { get 0() { return t('lab.espaco.semPreferencia'); }, get 1() { return t('lab.espaco.estadoDesempenhoMaisFundo'); }, get 2() { return t('lab.espaco.estadoDesempenhoMaisLeve'); } }, affects: ['multi', 'burst', 'latency', 'frames'],
      get what() { return t('lab.espaco.frequenciaNucleoFicaEnquantoEsta'); } }),
    { id: 'amdslider', group: 'desempenho', sub: 'SUB_AMDSLIDER', subGuid: AMD_SLIDER, setting: 'AMDSLIDER', guid: '7ec1751b-60ed-4588-afb5-9819d3d77d90', get label() { return t('lab.espaco.controleDeslizanteEnergiaAmd'); }, values: [3, 2, 1, 0], risk: 'baixo', novelty: 'pouco-conhecido', hidden: false, affects: CPU,
      names: { get 0() { return t('lab.espaco.economiaBateria'); }, get 1() { return t('lab.espaco.melhorBateria'); }, get 2() { return t('lab.espaco.melhorDesempenho'); }, get 3() { return t('lab.espaco.maximoDesempenho'); } },
      get what() { return t('lab.espaco.notebooksProcessadorAmdMudaVez'); } },

    /* Núcleos híbridos (Intel 12ª geração em diante e afins): só aparecem quando o PC tem dois tipos de núcleo. */
    p('perfepp1', 'hibrido', 'PERFEPP1', '36687f9e-e3a5-4dbf-b1dc-15eb381c6864', () => t('lab.espaco.eppNucleosEficiencia'), [0, 10, 25, 33, 50, 60, 75, 85], { unit: '%', hybrid: true,
      get what() { return t('lab.espaco.preferenciaDesempenhoEnergeticoSoNucleos'); } }),
    p('minstate1', 'hibrido', 'PROCTHROTTLEMIN1', '893dee8e-2bef-41e0-89c6-b55d0929964d', () => t('lab.espaco.estadoMinimoNucleosEficiencia'), [100, 75, 50, 25, 5, 0], { unit: '%', hybrid: true, affects: RESP,
      get what() { return t('lab.espaco.pisoDesempenhoCores'); } }),
    p('maxstate1', 'hibrido', 'PROCTHROTTLEMAX1', 'bc5038f7-23e0-4960-96da-33abaf5935ed', () => t('lab.espaco.estadoMaximoNucleosEficiencia'), [100, 90, 80, 60, 50], { unit: '%', hybrid: true,
      get what() { return t('lab.espaco.tetoCoresBaixarPodeDeixar'); } }),
    p('incpol1', 'hibrido', 'PERFINCPOL1', '465e1f50-b610-473a-ab58-00d1077dc419', () => t('lab.espaco.aumentoDesempenhoNucleosEficiencia'), [2, 3, 1, 0], { names: INC, hybrid: true, affects: RESP,
      get what() { return t('lab.espaco.comoCoresSobemFrequencia'); } }),
    p('decpol1', 'hibrido', 'PERFDECPOL1', '40fbefc7-2e9d-4d25-a185-0cfd8574bac7', () => t('lab.espaco.reducaoDesempenhoNucleosEficiencia'), [1, 0, 2], { names: DEC, hybrid: true, affects: RESP,
      get what() { return t('lab.espaco.comoCoresDescemFrequencia'); } }),
    p('incthr1', 'hibrido', 'PERFINCTHRESHOLD1', '06cadf0e-64ed-448a-8927-ce7bf90eb35e', () => t('lab.espaco.limiteAumentoNucleosEficiencia'), [10, 5, 20, 30, 60, 90], { unit: '%', hybrid: true, affects: RESP,
      get what() { return t('lab.espaco.partirQuantoUsoCoresAceleram'); } }),
    p('decthr1', 'hibrido', 'PERFDECTHRESHOLD1', '12a0ab44-fe28-4fa9-b3bd-4b64f44960a7', () => t('lab.espaco.limiteReducaoNucleosEficiencia'), [5, 10, 20, 40], { unit: '%', hybrid: true, affects: RESP,
      get what() { return t('lab.espaco.abaixoQuantoUsoCoresDesaceleram'); } }),
    p('inctime1', 'hibrido', 'PERFINCTIME1', '984cf492-3bed-4488-a8f9-4286c97bf5ab', () => t('lab.espaco.tempoAumentoNucleosEficiencia'), [1, 2, 3, 5], { unit: ` ${t('lab.espaco.intervaloS')}`, hybrid: true, affects: RESP,
      get what() { return t('lab.espaco.checagensAteCoresAcelerarem'); } }),
    p('dectime1', 'hibrido', 'PERFDECTIME1', 'd8edeb9b-95cf-4f95-a73c-b061973693c9', () => t('lab.espaco.tempoReducaoNucleosEficiencia'), [10, 5, 3, 1], { unit: ` ${t('lab.espaco.intervaloS')}`, hybrid: true, affects: RESP,
      get what() { return t('lab.espaco.checagensAteCoresDesacelerarem'); } }),
    p('mincores1', 'hibrido', 'CPMINCORES1', '0cc5b647-c1df-4637-891a-dec35c318584', () => t('lab.espaco.minimoNucleosEficienciaAcordados'), [100, 75, 50, 25, 0], { unit: '%', hybrid: true, affects: ['multi', 'burst', 'latency'],
      get what() { return t('lab.espaco.quantosCoresFicamSempreAcordados'); } }),
    p('maxcores1', 'hibrido', 'CPMAXCORES1', 'ea062031-0e34-4ff1-9b6d-eb1059334029', () => t('lab.espaco.maximoNucleosEficienciaAcordados'), [100, 75, 50, 25, 0], { unit: '%', hybrid: true, affects: ['multi', 'burst'],
      get what() { return t('lab.espaco.limiteCoresAcordados0Empurra'); } }),
    p('latperf1', 'hibrido', 'LATENCYHINTPERF1', '619b7505-003b-4e82-b7a6-4dd29c300972', () => t('lab.espaco.desempenhoAvisoLatenciaEficiencia'), [100, 90, 75, 50], { unit: '%', hybrid: true, affects: RESP,
      get what() { return t('lab.espaco.desempenhoGarantidoCoresQuandoPrograma'); } }),
    p('latunpark1', 'hibrido', 'LATENCYHINTUNPARK1', '616cdaa5-695e-4545-97ad-97dc2d1bdd89', () => t('lab.espaco.coresAcordadosAvisoLatencia'), [100, 50, 25, 10], { unit: '%', hybrid: true, affects: ['burst', 'latency'],
      get what() { return t('lab.espaco.quantosCoresAcordamQuandoPrograma'); } }),
    p('cpperf1', 'hibrido', 'CPPERF1', '447235c7-6a8d-4cc0-8e24-9eaf70b96e2c', () => t('lab.espaco.desempenhoCoresEstacionados'), [2, 0, 1], { names: { get 0() { return t('lab.espaco.semPreferencia'); }, get 1() { return t('lab.espaco.estadoDesempenhoMaisFundo'); }, get 2() { return t('lab.espaco.estadoDesempenhoMaisLeve'); } }, hybrid: true, affects: ['multi', 'burst', 'latency'],
      get what() { return t('lab.espaco.frequenciaCoreEstacionadoFicaEsperando'); } }),
    p('heteroinctime', 'hibrido', 'HETEROINCREASETIME', '4009efa7-e72d-4cba-9edf-91084ea8cbc3', () => t('lab.espaco.tempoAcordarMaisCores'), [1, 2, 3, 5, 8], { unit: ` ${t('lab.espaco.intervaloS')}`, hybrid: true, affects: ['multi', 'burst', 'frames'],
      get what() { return t('lab.espaco.quantasChecagensCargaAltaAte'); } }),
    p('heterodectime', 'hibrido', 'HETERODECREASETIME', '7f2492b6-60b1-45e5-ae55-773f8cd5caec', () => t('lab.espaco.tempoEstacionarCores'), [10, 5, 3, 1], { unit: ` ${t('lab.espaco.intervaloS')}`, hybrid: true, affects: ['multi', 'burst', 'frames'],
      get what() { return t('lab.espaco.quantasChecagensCargaBaixaAte'); } }),
    p('heteropolicy', 'hibrido', 'HETEROPOLICY', '7f2f5cfa-f10c-4823-b5e1-e93ae85f46b5', () => t('lab.espaco.politicaHeterogeneaVigor'), [0, 1, 2, 3, 4], { names: HETERO, hybrid: true, novelty: 'raro',
      get what() { return t('lab.espaco.qualConjuntoRegrasWindowsUsa'); } }),
    p('schedpolicy', 'hibrido', 'SCHEDPOLICY', '93b8b6dc-0698-4d1c-9ee4-0644e900c85d', () => t('lab.espaco.agendamentoTarefasLongasP'), [2, 1, 5, 0, 4, 3], { names: SCHED, hybrid: true,
      get what() { return t('lab.espaco.ondeWindowsColocaTarefasRodam'); } }),
    p('shortschedpolicy', 'hibrido', 'SHORTSCHEDPOLICY', 'bae08b81-2d5e-4688-ad6a-13243356654b', () => t('lab.espaco.agendamentoTarefasCurtasP'), [2, 1, 5, 0, 4, 3], { names: SCHED, hybrid: true, affects: RESP,
      get what() { return t('lab.espaco.ondeWindowsColocaTarefasRapidas'); } }),
    p('class1initial', 'hibrido', 'HETEROCLASS1INITIALPERF', '1facfc65-a930-4bc5-9f38-504ec097bbc0', () => t('lab.espaco.desempenhoInicialCoresAcordar'), [100, 75, 50, 25], { unit: '%', hybrid: true, affects: RESP,
      get what() { return t('lab.espaco.frequenciaCoreComecaQuandoAcorda'); } }),
    p('class0floor', 'hibrido', 'HETEROCLASS0FLOORPERF', 'fddc842b-8364-4edc-94cf-c17f60de1c80', () => t('lab.espaco.pisoPCoresCoresAtivos'), [100, 75, 50, 25, 0], { unit: '%', hybrid: true, affects: RESP,
      get what() { return t('lab.espaco.desempenhoMinimoNucleosDesempenhoEnquanto'); } }),

    /* Armazenamento */
    { id: 'ahcilpm', group: 'armazenamento', sub: 'SUB_DISK', subGuid: DISK, setting: 'AHCILPM', guid: '0b2d69d7-a2a1-449c-9680-f91c70521c60', get label() { return t('lab.espaco.gerenciamentoEnergiaLinkAhciSata'); }, values: [0, 1, 2, 3, 4], risk: 'baixo', novelty: 'raro', hidden: true, affects: ['disk'],
      names: { get 0() { return t('lab.espaco.ativoSemEconomia'); }, 1: 'HIPM', 2: 'DIPM', 3: 'HIPM+DIPM', get 4() { return t('lab.espaco.maisBaixo'); } },
      get what() { return t('lab.espaco.caboSataEntraRepousoEntre'); } },
    { id: 'nvmeidle', group: 'armazenamento', sub: 'SUB_DISK', subGuid: DISK, setting: 'NVMEIDLE', guid: 'd639518a-e56d-4345-8af2-b9f32fb26109', get label() { return t('lab.espaco.tempoAteNvmeEntrarRepouso'); }, values: [0, 50, 100, 200, 500, 1000, 2000, 5000], unit: ' ms', max: 60000, risk: 'baixo', novelty: 'raro', hidden: true, affects: ['disk'],
      get what() { return t('lab.espaco.quantoTempoParadoAteSsd'); } },
    { id: 'nvmeidle2', group: 'armazenamento', sub: 'SUB_DISK', subGuid: DISK, setting: 'NVMEIDLE2', guid: 'd3d55efd-c1ff-424e-9dc3-441be7833010', get label() { return t('lab.espaco.tempoAteNvmeEntrarRepouso2'); }, values: [0, 500, 1000, 2000, 5000, 10000], unit: ' ms', max: 600000, risk: 'baixo', novelty: 'raro', hidden: true, affects: ['disk'],
      get what() { return t('lab.espaco.segundoDegrauEconomiaNvmeMais'); } },
    { id: 'nvmetol', group: 'armazenamento', sub: 'SUB_DISK', subGuid: DISK, setting: 'NVMETOLERANCE', guid: 'fc95af4d-40e7-4b6d-835a-56d131dbc80e', get label() { return t('lab.espaco.latenciaToleradaPeloNvmePrincipal'); }, values: [0, 1, 5, 10, 15, 50, 100], unit: ' ms', max: 1000, risk: 'baixo', novelty: 'raro', hidden: true, affects: ['disk'],
      get what() { return t('lab.espaco.quantoAtrasoWindowsAceitaSsd'); } },
    { id: 'nvmetol2', group: 'armazenamento', sub: 'SUB_DISK', subGuid: DISK, setting: 'NVMETOLERANCE2', guid: 'dbc9e238-6de9-49e3-92cd-8c2b4946b472', get label() { return t('lab.espaco.latenciaToleradaPeloNvmeSecundario'); }, values: [0, 1, 5, 15, 50, 100], unit: ' ms', max: 1000, risk: 'baixo', novelty: 'raro', hidden: true, affects: ['disk'],
      get what() { return t('lab.espaco.mesmoLimiteSegundoDegrauEconomia'); } },
    { id: 'nvmenoppme', group: 'armazenamento', sub: 'SUB_DISK', subGuid: DISK, setting: 'NVMENOPPME', guid: 'fc7372b6-ab2d-43ee-8797-15e9841f2cca', get label() { return t('lab.espaco.economiaEnergiaNaoOperacionalNvme'); }, values: [0, 1], names: ONOFF, risk: 'baixo', novelty: 'raro', hidden: true, affects: ['disk'],
      get what() { return t('lab.espaco.deixaSsdDesligarPartesInternas'); } },
    { id: 'ahciadaptive', group: 'armazenamento', sub: 'SUB_DISK', subGuid: DISK, setting: 'AHCIADAPTIVE', guid: 'dab60367-53fe-4fbc-825e-521d069d2456', get label() { return t('lab.espaco.tempoOciosoLinkAhciAntes'); }, values: [0, 100, 500, 1000, 5000], unit: ' ms', max: 300000, risk: 'baixo', novelty: 'raro', hidden: true, affects: ['disk'],
      get what() { return t('lab.espaco.quantoTempoCaboSataPrecisa'); } },
    { id: 'diskburst', group: 'armazenamento', sub: 'SUB_DISK', subGuid: DISK, setting: 'DISKBURSTIGNORE', guid: '80e3c60e-bb94-4ad8-bbe0-0d3195efc663', get label() { return t('lab.espaco.ignorarRajadasCurtasDisco'); }, values: [0, 1, 5, 10], unit: ' s', max: 300, risk: 'baixo', novelty: 'raro', hidden: true, affects: ['disk'],
      get what() { return t('lab.espaco.quantoTempoAtividadeCurtaDisco'); } },
    { id: 'diskidle', group: 'armazenamento', sub: 'SUB_DISK', subGuid: DISK, setting: 'DISKIDLE', guid: '6738e2c4-e8a5-4a42-b16a-e040e769756e', get label() { return t('lab.espaco.desligarDiscoDepois'); }, values: [0, 60, 300, 600, 1200, 3600], unit: ' s', max: 100000, risk: 'baixo', novelty: 'conhecido', hidden: false, affects: ['disk'],
      get what() { return t('lab.espaco.hdsQuantoTempoParadoAte'); } },

    /* PCI Express */
    { id: 'aspm', group: 'barramento', sub: 'SUB_PCIEXPRESS', subGuid: PCIE, setting: 'ASPM', guid: 'ee12f906-d277-404b-b6da-e5fa1a576df5', get label() { return t('lab.espaco.gerenciamentoEnergiaEstadoLinkAspm'); }, values: [0, 1, 2], risk: 'baixo', novelty: 'pouco-conhecido', hidden: false, affects: ['disk', 'latency'],
      names: { get 0() { return t('lab.espaco.desligado'); }, get 1() { return t('lab.espaco.economiaModerada'); }, get 2() { return t('lab.espaco.economiaMaxima'); } },
      get what() { return t('lab.espaco.economiaEnergiaBarramentoSsdNvme'); } },

    /* Rede */
    { id: 'wifipower', group: 'rede', sub: 'SUB_WIFI', subGuid: WIFI, setting: 'WIFIPOWERSAVING', guid: '12bbebe6-58d6-4636-95bb-3217ef867c1a', get label() { return t('lab.espaco.economiaEnergiaWiFi'); }, values: [0, 1, 2, 3], risk: 'baixo', novelty: 'conhecido', hidden: false, affects: ['network'],
      names: { get 0() { return t('lab.espaco.desempenhoMaximo'); }, get 1() { return t('lab.espaco.economiaBaixa'); }, get 2() { return t('lab.espaco.economiaMedia'); }, get 3() { return t('lab.espaco.economiaMaxima'); } },
      get what() { return t('lab.espaco.deixaRadioWiFiCochilar'); } }
  ];

  /* No Linux o laboratório testa os perfis do power-profiles-daemon e o GameMode, sem root. Os outros (`senha`) só entram
     quando a pessoa começa a rodada e digita a senha do sistema (0.11.21, electron/linux/ajustes-lab.cjs). */
  const LINUX_SPACE = [
    { id: 'ppd', group: 'desempenho', sub: 'PPD', setting: 'PROFILE', get label() { return t('lab.espaco.perfilEnergiaSistema'); }, values: [2, 1, 0], risk: 'baixo', novelty: 'conhecido', hidden: false, platform: 'linux', affects: ['single', 'multi', 'burst'],
      names: { get 0() { return t('lab.espaco.economiaEnergia'); }, get 1() { return t('lab.espaco.equilibrado'); }, get 2() { return t('lab.espaco.desempenho'); } },
      get what() { return t('lab.espaco.perfilPowerProfilesDaemonMuda'); } },
    { id: 'gamemode', group: 'desempenho', sub: 'GAMEMODE', setting: 'REQUEST', get label() { return t('lab.espaco.linuxGamemode'); }, values: [0, 1], names: ONOFF, risk: 'baixo', novelty: 'pouco-conhecido', hidden: false, platform: 'linux', soPessoa: true, affects: ['single', 'multi', 'burst', 'frames'],
      get what() { return t('lab.espaco.linuxGamemodeQue'); } },
    { id: 'cpulinux', group: 'desempenho', sub: 'CPUFREQ', setting: 'GOVERNOR', get label() { return t('lab.espaco.linuxProcessador'); }, values: [0, 1, 2, 3], risk: 'moderado', novelty: 'pouco-conhecido', hidden: false, platform: 'linux', soPessoa: true, senha: true, affects: ['single', 'multi', 'burst', 'frames', 'latency'],
      names: { get 0() { return t('lab.espaco.economiaEnergia'); }, get 1() { return t('lab.espaco.equilibrado'); }, get 2() { return t('lab.espaco.linuxRespostaRapida'); }, get 3() { return t('lab.espaco.desempenho'); }, get 9() { return t('lab.espaco.linuxComoEstava'); } },
      get what() { return t('lab.espaco.linuxProcessadorQue'); } },
    { id: 'agendadordisco', group: 'armazenamento', sub: 'BLOCK', setting: 'SCHEDULER', get label() { return t('lab.espaco.linuxFilaDisco'); }, values: [0, 1, 2, 3], risk: 'baixo', novelty: 'pouco-conhecido', hidden: false, platform: 'linux', soPessoa: true, senha: true, affects: ['disk'],
      names: { get 0() { return t('lab.espaco.linuxSemFila'); }, 1: 'mq-deadline', 2: 'kyber', 3: 'bfq', get 9() { return t('lab.espaco.linuxComoEstava'); } },
      get what() { return t('lab.espaco.linuxFilaDiscoQue'); } },
    { id: 'mglru', group: 'memoria', sub: 'VM', setting: 'LRU_GEN', get label() { return t('lab.espaco.linuxMglru'); }, values: [0, 7], names: { get 0() { return t('lab.espaco.desligado'); }, get 7() { return t('lab.espaco.linuxCompleto'); } }, risk: 'moderado', novelty: 'raro', hidden: false, platform: 'linux', soPessoa: true, senha: true, affects: ['aperto'],
      get what() { return t('lab.espaco.linuxMglruQue'); } },
    { id: 'pagecluster', group: 'memoria', sub: 'VM', setting: 'PAGE_CLUSTER', get label() { return t('lab.espaco.linuxPaginas'); }, values: [0, 1, 2, 3], names: { get 0() { return t('lab.espaco.linuxUmaPagina'); }, 1: '2', 2: '4', 3: '8' }, risk: 'baixo', novelty: 'raro', hidden: false, platform: 'linux', soPessoa: true, senha: true, affects: ['aperto'],
      get what() { return t('lab.espaco.linuxPaginasQue'); } },
    { id: 'zramtipo', group: 'memoria', sub: 'ZRAM', setting: 'COMP_ALGORITHM', get label() { return t('lab.espaco.linuxZram'); }, values: [0, 1], names: { 0: 'lz4', 1: 'zstd', get 9() { return t('lab.espaco.linuxComoEstava'); } }, risk: 'moderado', novelty: 'raro', hidden: false, platform: 'linux', soPessoa: true, senha: true, affects: ['aperto'],
      get what() { return t('lab.espaco.linuxZramQue'); } }
  ];

  return { SPACE, LINUX_SPACE, GROUPS, PROC, DISK, PCIE, AMD_SLIDER, WIFI };
});
