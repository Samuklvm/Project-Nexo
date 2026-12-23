/*
 * Quem mais anda devagar com um jogo aberto, no Windows (v0.11.21, itens 1 e 2). O coletor é quem muda e devolve
 * (sensor-host/AbasParadas.cs e FundoLeve.cs); aqui fica só a escolha.
 *
 * PAGINAS: navegadores e programas feitos como navegador. Só as páginas deles, e só enquanto ninguém vê uma janela nem ouve
 * um som do programa. De fora: chamadas, música e o que desenha por cima do jogo.
 */
const PAGINAS = Object.freeze(['chrome', 'msedge', 'brave', 'opera', 'vivaldi', 'Code', 'Cursor', 'Notion', 'Figma', 'Obsidian', 'Postman', 'GitHubDesktop', 'claude', 'ChatGPT']);

const SERVICO_DO_NODE = 'node.mojom.NodeService';

/** As peças do Nexo que trabalham escondidas (o Cortex e as tarefas longas). A janela, a placa e a rede ficam de fora. */
const pecasDoNexo = (metricas = []) => metricas.filter((m) => m.type === 'Utility' && m.serviceName === SERVICO_DO_NODE).map((m) => m.pid);

module.exports = { PAGINAS, pecasDoNexo };
