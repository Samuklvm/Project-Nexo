/*
 * Os planos de energia do Windows (0.11.20, item 66): ler todas as opções, inclusive as escondidas, copiar, gravar e ativar.
 * Quem faz é o coletor, pela powrprof.dll (sensor-host/PlanoDeEnergia.cs): um processo por lote, no lugar de abrir o
 * powercfg.exe para cada valor. Sem o coletor, o powercfg faz o mesmo.
 *
 * Nenhum dos dois edita um plano que não seja do Nexo: quem usa copia o plano antes (o nome começa com "Nexo").
 */
'use strict';

const { t } = require('../../src/i18n.js');

const GUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/* ---------- Leitura da saída do powercfg (independente do idioma do Windows) ---------- */
function parseAliases(text) {
  const map = {};
  for (const line of String(text).split(/\r?\n/)) {
    const match = line.trim().match(/^([0-9a-f-]{36})\s+(\S+)$/i);
    if (match) map[match[2].toUpperCase()] = match[1].toLowerCase();
  }
  return map;
}
function parseActive(text) { const match = String(text).match(GUID); return match ? match[0].toLowerCase() : null; }
function parseList(text) {
  return String(text).split(/\r?\n/).map((line) => {
    const guid = line.match(GUID);
    if (!guid) return null;
    // Nome entre parênteses: indexOf em vez de regex (linear mesmo com muitos parênteses).
    const open = line.indexOf('(');
    const close = open >= 0 ? line.indexOf(')', open + 1) : -1;
    return { guid: guid[0].toLowerCase(), name: close > open ? line.slice(open + 1, close).trim() : t('system.laboratorio.plano'), active: line.trim().endsWith('*') };
  }).filter(Boolean);
}
const parseDuplicate = parseActive;
/** Na saída de /qh, os dois últimos 0x… são o índice na tomada (AC) e na bateria (DC). */
function parseIndexes(text) {
  const values = [...String(text).matchAll(/0x([0-9a-f]{8})/gi)].map((match) => Number.parseInt(match[1], 16));
  if (values.length < 2) return null;
  return { ac: values[values.length - 2], dc: values[values.length - 1] };
}
/**
 * Saída completa de "powercfg /qh <plano>" (todos os subgrupos, inclusive ocultos), independente do idioma:
 * a indentação separa subgrupo (2 espaços) de configuração (4); "GUID Alias" é a linha sem GUID logo depois;
 * índices possíveis terminam em ": 000"; nas faixas, os 0x… vêm como mínimo, máximo, incremento, CA e CC.
 * Devolve { "<subGuid>/<guid>": { ac, dc, min, max, indexes }, "alias:SUB/SETTING": mesma entrada }.
 */
function parseQueryAll(text) {
  const map = {};
  let sub = null;
  let subAlias = null;
  let current = null;
  let lastGuidLine = null;
  const flush = () => {
    if (!current) return;
    const hex = current.hex;
    if (hex.length >= 2) {
      const entry = { ac: hex[hex.length - 2], dc: hex[hex.length - 1] };
      if (current.indexes.length) entry.indexes = current.indexes;
      else if (hex.length >= 4) { entry.min = hex[0]; entry.max = hex[1]; }
      map[`${current.sub}/${current.guid}`] = entry;
      if (current.subAlias && current.alias) map[`alias:${current.subAlias}/${current.alias}`] = entry;
    }
    current = null;
  };
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.replace(/\t/g, '    ');
    const guid = line.match(GUID);
    const indent = line.length - line.trimStart().length;
    if (guid && /\(/.test(line)) {
      if (indent <= 1) { flush(); sub = null; subAlias = null; lastGuidLine = 'scheme'; continue; }
      if (indent <= 3) { flush(); sub = guid[0].toLowerCase(); subAlias = null; lastGuidLine = 'sub'; continue; }
      flush();
      current = { sub, subAlias, guid: guid[0].toLowerCase(), alias: null, hex: [], indexes: [] };
      lastGuidLine = 'setting';
      continue;
    }
    const alias = line.match(/:\s*([A-Z][A-Z0-9_]{2,})\s*$/);
    if (alias && !/0x/i.test(line) && lastGuidLine) {
      if (lastGuidLine === 'sub') subAlias = alias[1];
      if (lastGuidLine === 'setting' && current) current.alias = alias[1];
      lastGuidLine = null;
      continue;
    }
    lastGuidLine = null;
    if (!current) continue;
    const index = line.match(/:\s*(\d{3})\s*$/);
    if (index) { current.indexes.push(Number.parseInt(index[1], 10)); continue; }
    const value = line.match(/0x([0-9a-f]{8})/i);
    if (value) current.hex.push(Number.parseInt(value[1], 16));
  }
  flush();
  return map;
}

const DO_NEXO = /^Nexo\b/;
const texto = ({ sub, ajuste, ac, dc }) => `${sub}/${ajuste}=${ac}${Number.isInteger(dc) ? `,${dc}` : ''}`;

/**
 * `powercfg(args)` devolve o texto e lança quando o Windows recusa; `nativo(args)` devolve { code, stdout } do coletor, ou é
 * null onde ele não existe. Um valor: { sub, ajuste, ac, dc?, nomes? }, em GUIDs; `nomes` é o par que o powercfg prefere.
 */
function createEnergia({ powercfg, nativo = null }) {
  /** A resposta do coletor, ou null para o powercfg tentar. A política da empresa vale para os dois: aí para. */
  async function pedir(...args) {
    if (!nativo) return null;
    let resposta;
    try {
      const { code, stdout } = await nativo(args);
      if (code !== 0) return null;
      resposta = JSON.parse(stdout);
    } catch { return null; }
    if (resposta?.erro === 'politica') throw new Error(t('system.energia.politica'));
    if (resposta?.erro === 'alheio') throw new Error(t('system.energia.planoDaPessoa'));
    return resposta && !resposta.erro ? resposta : null;
  }

  const energia = {
    doNexo: (plano) => DO_NEXO.test(plano?.name || ''),
    ativo: async () => (await pedir('ativo'))?.guid || parseActive(await powercfg(['/getactivescheme'])),
    async planos() {
      const lidos = await pedir('planos');
      return Array.isArray(lidos) && lidos.length ? lidos : parseList(await powercfg(['/list']));
    },
    /** { "<grupo>/<opção>": { ac, dc, min, max, indexes } }; vazio quando nada pôde ser lido. */
    async ler(plano) {
      const lido = await pedir('ler', plano).catch(() => null);
      if (lido && Object.keys(lido).length) return lido;
      try { return parseQueryAll(await powercfg(['/qh', plano])); } catch { return {}; }
    },
    async copiar(origem, nome, explica) {
      const feito = await pedir('copiar', origem, nome, explica);
      if (feito?.guid) return feito.guid;
      const guid = parseDuplicate(await powercfg(['/duplicatescheme', origem]));
      if (guid) await powercfg(['/changename', guid, nome, explica]);
      return guid;
    },
    /** Devolve as opções recusadas ("<grupo>/<opção>"); as outras ficaram gravadas. Só vale depois de ativar(). */
    async gravar(plano, valores) {
      if (!valores.length) return [];
      const feito = await pedir('gravar', plano, ...valores.map(texto));
      if (Array.isArray(feito?.recusados)) return feito.recusados;
      const recusados = [];
      for (const valor of valores) {
        const alvo = valor.nomes || [valor.sub, valor.ajuste];
        try {
          await powercfg(['/setacvalueindex', plano, ...alvo, String(valor.ac)]);
          if (Number.isInteger(valor.dc)) await powercfg(['/setdcvalueindex', plano, ...alvo, String(valor.dc)]);
        } catch { recusados.push(`${valor.sub}/${valor.ajuste}`); }
      }
      return recusados;
    },
    async ativar(plano) {
      if ((await pedir('ativar', plano))?.guid !== plano) await powercfg(['/setactive', plano]);
    }
  };
  return energia;
}

module.exports = { createEnergia, parseActive, parseAliases, parseDuplicate, parseIndexes, parseList, parseQueryAll };
