'use strict';
// O comum de ia-conversa.test.cjs e das partes ia-conversa-N.test.cjs: preparação, dublês e ajudantes.
const fs = require('node:fs');
const path = require('node:path');
const C = require('../src/ia/conversa.js');
const Page = require('../src/cortex/page.js');
const { createConversa } = require('../electron/conversa.cjs');
const { createIa } = require('../electron/ia.cjs');
const I18n = require('../src/i18n.js');

const NOW = Date.UTC(2026, 11, 4, 18, 0, 0);
const KEY = 'sk-or-v1-0123456789abcdef0123456789abcdef';
const ROOT = path.join(__dirname, '..');
const { joined: read } = require('./helpers/fontes.cjs'); // antigos monólitos: as partes juntas

const CTX = {
  pc: { os: 'Windows_NT 10.0.26100', cpu: 'AMD Ryzen 7 5800X3D', threads: 16, ramGb: 31.9, cpuUse: 12.4, memUse: 48, tempMax: 61.2 },
  hostname: 'PC-DO-SAMUEL',
  stats: { desde: NOW - 30 * 86400000, provadas: 1, abertas: 1, aguardando: 0, concluidas: 2, permission: 'pedir' },
  investigacoes: [
    { at: NOW - 86400000, sintoma: 'Processador ocupado', status: 'concluida', veredito: 'apoiada', vencedor: 'o ajuste Plano de energia', pensamento: 'Testei com o PC parado e a diferença apareceu.' },
    { at: NOW - 3600000, sintoma: 'Memória em uso', status: 'aberta', pensamento: 'Espero repetir.' },
    { at: NOW - 7200000, sintoma: 'Espaço usado no disco', status: 'concluida', veredito: 'correlacionada', vencedor: 'Programa pesado' }
  ],
  culpados: [{ name: 'chrome.exe', events: 4, minutes: 22 }],
  propostas: [{ title: 'Plano de energia de alto desempenho', status: 'provada' }, { title: 'Tirar 3 programas do início', status: 'proposta' }],
  analise: { at: NOW - 2 * 86400000, sinais: ['Driver antigo'] },
  aprendizado: { days: 28, episodes: 6 }
};

function memFs() {
  const files = new Map();
  return {
    files,
    readFile: async (p) => { if (!files.has(p)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); return files.get(p); },
    writeFile: async (p, v) => { files.set(p, String(v)); },
    rename: async (a, b) => { files.set(b, files.get(a)); files.delete(a); }
  };
}

module.exports = { fs, path, C, Page, createConversa, createIa, I18n, NOW, KEY, ROOT, read, CTX, memFs };
