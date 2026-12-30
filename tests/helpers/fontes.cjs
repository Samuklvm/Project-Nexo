/*
 * Os antigos monólitos agora são várias partes (0.11.17, fatia 17.1). Os testes que conferem o texto do código leem as
 * partes juntas, na ordem em que carregam, como se ainda fossem um arquivo só.
 */
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..', '..');

const PARTES = {
  'src/view-cortex.js': ['base', 'investigacoes', 'forja', 'salas', 'conversa', 'laboratorio', 'painel', 'cena', 'ambiente', 'efeitos', 'saude', 'inicio'].map((p) => `src/views/cortex/${p}.js`),
  'main.cjs': ['main.cjs', ...['registro', 'estado', 'vida', 'idioma', 'sistema', 'sensores', 'atualizacao', 'janela', 'manutencao', 'bench', 'monitor', 'drivers', 'preferencias', 'detect', 'lab', 'analise', 'reinicio-seguro', 'reinicio', 'rede-carga', 'rede-linux', 'cortex', 'imunidade', 'consertos', 'otimizador', 'ajuste-adiado', 'interrupcoes', 'guardiao', 'inicio-rapido', 'perfis-jogo', 'memoria', 'jogo-aberto', 'ventoinhas', 'silencio', 'criadores', 'vigia', 'pecas-linux', 'ia', 'jarvis', 'lojas', 'sync', 'desinstalar'].map((p) => `electron/ipc/${p}.cjs`)],
  'src/cortex/cortex.cjs': ['src/cortex/cortex.cjs', 'src/cortex/ciclos/comum.cjs', 'src/cortex/index.cjs', ...['investigacao', 'medicao', 'ferramentas', 'observacao', 'propostas', 'descoberta', 'laboratorio', 'saude', 'sessoes', 'tique', 'repouso', 'replay', 'ajustes'].map((p) => `src/cortex/ciclos/${p}.cjs`)],
  'src/hardware-kb.js': ['src/hardware-kb.js', 'src/hardware-kb/processador.js', 'src/hardware-kb/amd-e-chipset.js', 'src/hardware-kb/memoria.js', 'src/hardware-kb/telas-discos-rede.js'],
  'src/deep-analysis.js': ['src/deep-analysis.js', 'src/deep-analysis/etapas.js', 'src/deep-analysis/observacao.js', 'src/deep-analysis/achados.js', 'src/deep-analysis/memoria-e-falhas.js', 'src/deep-analysis/drivers-e-rede.js', 'src/deep-analysis/portas-usb.js', 'src/deep-analysis/programas-inchando.js', 'src/deep-analysis/caminho-do-ssd.js', 'src/deep-analysis/disputa-na-placa.js', 'src/deep-analysis/limites-da-placa.js', 'src/deep-analysis/perfil-e-nota.js'],
  'src/drivers.js': ['src/drivers.js', 'src/drivers/versoes-e-sites.js', 'src/drivers/fabricantes.js', 'src/drivers/outros-dispositivos.js', 'src/drivers/download.js', 'src/drivers/resolver.js', 'src/drivers/anteriores.js', 'src/drivers/estados.js', 'src/drivers/ficha.js', 'src/drivers/grupos.js', 'src/drivers/linux.js'],
  'src/optimizer.js': ['src/optimizer.js', 'src/optimizer/plano.js', 'src/optimizer/execucao.js'],
  'src/space.js': ['src/space.js', 'src/space/estrelas.js', 'src/space/astros.js'],
  'src/ia/providers.js': ['src/ia/providers.js', 'src/ia/providers/catalogo.js', 'src/ia/providers/escolha-de-modelos.js'],
  'src/brain.js': ['src/brain.js', 'src/brain/episodios.js', 'src/brain/previsoes-e-avisos.js'],
  'src/ia/conversa.js': ['src/ia/conversa.js', 'src/ia/conversa/imagem.js', 'src/ia/conversa/quadro.js', 'src/ia/conversa/mensagens.js', 'src/ia/conversa/pacote.js'],
  'src/lab.js': ['src/lab.js', 'src/lab/espaco-e-regras.js', 'src/lab/continuar.js', 'src/lab/termica.js', 'src/lab/medicao.js', 'src/lab/sessao.js'],
  'src/cortex/engine.js': ['src/cortex/engine.js', 'src/cortex/engine/leitura.cjs', 'src/cortex/engine/passos.cjs'],
  'electron/ia.cjs': ['electron/ia.cjs', 'electron/ia/chaves-e-estado.cjs', 'electron/ia/provedores.cjs', 'electron/ia/perguntar.cjs', 'electron/ia/conexoes.cjs'],
  'electron/deep-run.cjs': ['electron/deep-run.cjs', 'electron/deep-run/contexto.cjs', 'electron/deep-run/etapas.cjs'],
  'electron/driver-download.cjs': ['electron/driver-download.cjs', 'electron/driver-download/fila.cjs', 'electron/driver-download/instalacao.cjs'],
  'electron/optimizer-system.cjs': ['electron/optimizer-system.cjs', 'electron/optimizer-system/leituras.cjs', 'electron/optimizer-system/execucao.cjs'],
  'src/cortex/memory.cjs': ['src/cortex/memory.cjs', 'src/cortex/memory/gravacao-e-leitura.cjs'],
  'electron/system-scan.cjs': ['electron/system-scan.cjs', 'electron/system-scan/base.cjs', 'electron/system-scan/ajustes.cjs', 'electron/system-scan/validacao.cjs'],
  'electron/deep-scan.cjs': ['electron/deep-scan.cjs', 'electron/deep-scan/scripts-windows.cjs', 'electron/deep-scan/leitura.cjs', 'electron/deep-scan/linux.cjs'],
  'electron/elevate.cjs': ['electron/elevate.cjs', 'electron/elevate/drivers-e-restauracao.cjs', 'electron/elevate/servicos-e-ajustes.cjs'],
  'electron/imunidade.cjs': ['electron/imunidade.cjs', 'electron/imunidade/despejo.cjs', 'electron/imunidade/cache-linux.cjs', 'electron/imunidade/forja.cjs', 'electron/imunidade/base.cjs', 'electron/imunidade/linux.cjs', 'electron/imunidade/windows-update.cjs', 'electron/imunidade/windows.cjs'],
  'src/features.js': ['src/features.js', 'src/features/base.js', 'src/features/filtros-e-fixos.js', 'src/features/tela.js'],
  'src/view-conversa.js': ['src/view-conversa.js', 'src/view-conversa/base.js', 'src/view-conversa/mente.js', 'src/view-conversa/pensamento.js', 'src/view-conversa/acoes.js', 'src/view-conversa/imagem.js', 'src/view-conversa/pontos.js'],
  'src/view-deep.js': ['src/view-deep.js', 'src/view-deep/constelacao.js', 'src/view-deep/progresso.js', 'src/view-deep/portas-usb.js', 'src/view-deep/relatorio.js'],
  'src/view-drivers.js': ['src/view-drivers.js', 'src/view-drivers/base.js', 'src/view-drivers/lista.js', 'src/view-drivers/copias.js', 'src/view-drivers/inspetor.js', 'src/view-drivers/doca.js', 'src/view-drivers/cartoes-e-backups.js', 'src/view-drivers/eventos.js'],
  'src/view-optimizer.js': ['src/view-optimizer.js', 'src/view-optimizer/base.js', 'src/view-optimizer/resultado.js', 'src/view-optimizer/achados.js'],
  'src/view-sessions.js': ['src/view-sessions.js', 'src/view-sessions/base.js', 'src/view-sessions/caixa-preta.js', 'src/view-sessions/gravacao.js', 'src/view-sessions/pecas-linux.js'],
  'src/novidades.js': ['src/novidades.js', 'src/novidades/0.11.4-a-0.11.11.js', 'src/novidades/0.8.0-a-0.11.3.js'],
  'dev/mock-bridge.js': ['dev/mock-bridge.js', 'dev/mock-bridge/biblioteca.js', 'dev/mock-bridge/analise-profunda.js'],
};

/** As partes de um antigo monólito, na ordem de carga (ou o próprio arquivo, se não foi fatiado). */
const partes = (file) => PARTES[file] || [file];
/** O texto de todas as partes juntas (CRLF normalizado, como os testes já faziam). */
const joined = (file) => partes(file).map((f) => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n')).join('\n');

/**
 * Ordem em que a tela carrega um script fatiado em NexoPartes: as partes primeiro (elas se registram), o principal por
 * último. A ponte simulada (dev/mock-bridge.js) é o contrário: o principal vem antes, como em partes().
 */
const carga = (file) => {
  const lista = partes(file);
  return lista.length > 1 ? [...lista.slice(1), lista[0]] : lista;
};

/* Os textos da tela moram em locales/pt-BR (0.11.18). */
const textos = Object.assign({}, ...['common', 'settings', 'cortex', 'lab', 'imunidade', 'system'].map((n) => JSON.parse(fs.readFileSync(path.join(root, 'locales', 'pt-BR', `${n}.json`), 'utf8'))));
/** O texto em português de uma chave (falha se ela não existir). */
const texto = (key) => {
  if (!Object.hasOwn(textos, key)) throw new Error(`falta a chave ${key} em locales/pt-BR`);
  return textos[key];
};
/** joined(), com cada t('chave') e data-i18n trocado pelo português: o teste lê o que a pessoa lê. */
const comTextos = (file) => joined(file)
  .replace(/\$\{t\('([\w.-]+)'\)\}/g, (all, key) => textos[key] ?? all)
  .replace(/\bt\('([\w.-]+)'\)/g, (all, key) => (Object.hasOwn(textos, key) ? `'${textos[key]}'` : all))
  .replace(/\bt\('([\w.-]+)', /g, (all, key) => (Object.hasOwn(textos, key) ? `t('${textos[key]}', ` : all));

module.exports = { PARTES, partes, joined, carga, texto, comTextos };
