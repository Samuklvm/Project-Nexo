/*
 * O Nexo instalado pela Microsoft Store (0.11.21, fatia 21.6). É o mesmo app, com quatro diferenças:
 *   - quem atualiza é a Store: o atualizador do GitHub baixaria o instalador comum e deixaria dois Nexos no PC;
 *   - nada pede administrador ao abrir, nem cria tarefa do Agendador ou serviço (a pasta do pacote muda a cada versão);
 *   - iniciar com o Windows é a tarefa do próprio pacote, que a pessoa liga nas Configurações do Windows;
 *   - quem desinstala é o Windows; o Nexo desfaz o que deixou no PC e abre a tela certa.
 * O Electron marca process.windowsStore quando o processo roda com a identidade de um pacote.
 */
const NA_LOJA = Boolean(process.windowsStore);

/** Instalado pelo instalador do Nexo (nem rodando do código, nem pela Store). */
const peloInstalador = (app, naLoja = NA_LOJA) => app?.isPackaged === true && !naLoja;

/** Resposta única dos três canais de atualização na versão da Store. */
const estadoDaLoja = (versao) => ({ state: 'store', version: versao, currentVersion: versao });

module.exports = { NA_LOJA, estadoDaLoja, peloInstalador };
