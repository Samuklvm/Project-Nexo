/*
 * Recursos de cada tela: cartões pequenos com uma leitura, uma ferramenta ou uma ação de verdade.
 * Cada recurso declara de onde vêm os dados; nada é inventado. Sem o dado, o cartão diz o que falta.
 * As fontes lentas (PowerShell, rede) só carregam quando a tela abre, ficam em cache e nunca rodam com o app sem foco.
 * O painel só redesenha a tela aberta, no máximo a cada 3 s, e para quando o app perde o foco.
 */
(function () {
  const compartilhado = {}; // as partes (src/features/) leem e escrevem aqui
  ['base', 'filtros-e-fixos', 'tela'].map((nome) => window.NexoPartes[`features/${nome}`]).forEach((instalar) => instalar(compartilhado)); // base, filtros-e-fixos, tela
})();
