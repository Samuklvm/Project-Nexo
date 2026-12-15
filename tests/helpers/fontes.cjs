/*
 * Os antigos monólitos agora são várias partes (0.11.17, fatia 17.1). Os testes que conferem o texto do código leem as
 * partes juntas, na ordem em que carregam, como se ainda fossem um arquivo só.
 */
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..', '..');

const PARTES = {
  'src/view-cortex.js': ['base', 'investigacoes', 'forja', 'salas', 'conversa', 'laboratorio', 'painel', 'cena', 'ambiente', 'efeitos', 'saude', 'inicio'].map((p) => `src/views/cortex/${p}.js`),
  'main.cjs': ['main.cjs', ...['registro', 'estado', 'idioma', 'sistema', 'sensores', 'atualizacao', 'janela', 'manutencao', 'bench', 'monitor', 'drivers', 'preferencias', 'detect', 'lab', 'analise', 'reinicio', 'cortex', 'imunidade', 'otimizador', 'ia', 'jarvis', 'lojas', 'sync', 'desinstalar'].map((p) => `electron/ipc/${p}.cjs`)],
  'src/cortex/cortex.cjs': ['src/cortex/cortex.cjs', 'src/cortex/ciclos/comum.cjs', 'src/cortex/index.cjs', ...['investigacao', 'medicao', 'ferramentas', 'observacao', 'propostas', 'descoberta', 'laboratorio', 'saude', 'sessoes', 'tique', 'repouso', 'replay', 'ajustes'].map((p) => `src/cortex/ciclos/${p}.cjs`)]
};

/** As partes de um antigo monólito, na ordem de carga (ou o próprio arquivo, se não foi fatiado). */
const partes = (file) => PARTES[file] || [file];
/** O texto de todas as partes juntas (CRLF normalizado, como os testes já faziam). */
const joined = (file) => partes(file).map((f) => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n')).join('\n');

module.exports = { PARTES, partes, joined };
