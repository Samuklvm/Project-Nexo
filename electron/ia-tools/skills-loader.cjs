/*
 * Habilidades em SKILL.md (v0.11.19, fatia 19.3, item 33): receitas de investigação escritas para a IA, em três níveis.
 *
 *   1. nome e descrição, do cabeçalho: sempre no pedido de sistema (uma linha por habilidade);
 *   2. o corpo (menos de 500 linhas): só quando a IA abre a habilidade;
 *   3. os anexos da pasta: só quando o corpo manda ler um deles.
 *
 * Só carrega as que vêm com o app (electron/skills/<nome>/SKILL.md). O cabeçalho aceita name e description e mais nada:
 * um SKILL.md que peça hooks, comandos ou ferramentas extras é recusado inteiro, porque uma habilidade é texto para ler,
 * nunca algo que roda.
 */
'use strict';

const { createHash } = require('crypto');

const NOME = /^[a-z][a-z0-9-]{2,49}$/;
const ANEXO = /^[a-z][a-z0-9-]{1,49}\.md$/;
const CORPO_LINHAS = 500;
const DESCRICAO_MAX = 200;
const ARQUIVO_MAX = 64 * 1024;

/** "---\nname: x\ndescription: y\n---\ncorpo". Só chave: valor numa linha; não é um leitor de YAML completo, de propósito. */
function lerSkill(texto) {
  const linhas = String(texto || '').replace(/^\uFEFF/, '').split(/\r?\n/);
  const fim = linhas[0] === '---' ? linhas.indexOf('---', 1) : -1;
  if (fim < 0) throw new Error('sem o cabeçalho entre ---');
  const campos = {};
  for (const linha of linhas.slice(1, fim)) {
    if (!linha.trim()) continue;
    const corte = linha.indexOf(':');
    const chave = corte > 0 ? linha.slice(0, corte).trim() : '';
    if (chave !== 'name' && chave !== 'description') throw new Error(`o cabeçalho só aceita name e description (veio "${(chave || linha).slice(0, 30)}")`);
    campos[chave] = linha.slice(corte + 1).trim().replace(/^(["'])(.*)\1$/, '$2');
  }
  const corpo = linhas.slice(fim + 1);
  if (!NOME.test(campos.name || '')) throw new Error('nome inválido');
  if (!campos.description || campos.description.length > DESCRICAO_MAX) throw new Error(`a descrição precisa ter de 1 a ${DESCRICAO_MAX} letras`);
  if (corpo.length >= CORPO_LINHAS) throw new Error(`o corpo passa de ${CORPO_LINHAS} linhas: leve o detalhe para um anexo`);
  return { nome: campos.name, descricao: campos.description, corpo: corpo.join('\n').trim() };
}

function criarSkills({ fs, path, pasta, log = () => {} }) {
  let prontas = null;
  function ler(arquivo) {
    if (fs.statSync(arquivo).size > ARQUIVO_MAX) throw new Error('arquivo grande demais');
    return fs.readFileSync(arquivo, 'utf8');
  }
  /** nome -> { nome, descricao, versao, anexos }. Lidas uma vez; a que tem defeito fica de fora e vira registro. */
  function todas() {
    if (prontas) return prontas;
    prontas = new Map();
    let pastas = [];
    try { pastas = fs.readdirSync(pasta, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort((a, b) => a.localeCompare(b)); } catch (e) { log('skills', `a pasta não abriu: ${e.message}`); }
    for (const nome of pastas) {
      try {
        const texto = ler(path.join(pasta, nome, 'SKILL.md')).replace(/\r\n/g, '\n');
        const skill = lerSkill(texto);
        if (skill.nome !== nome) throw new Error(`a pasta e o nome não batem (${skill.nome})`);
        const anexos = fs.readdirSync(path.join(pasta, nome)).filter((f) => f !== 'SKILL.md' && ANEXO.test(f));
        prontas.set(nome, Object.freeze({ nome, descricao: skill.descricao, versao: createHash('sha256').update(texto).digest('hex').slice(0, 8), anexos: Object.freeze(anexos) }));
      } catch (e) { log('skills', `${nome} ficou de fora: ${String(e?.message || e).slice(0, 200)}`); }
    }
    return prontas;
  }

  /** Nível 1: as linhas que entram no pedido de sistema. */
  const resumo = () => [...todas().values()].map((s) => `- ${s.nome}: ${s.descricao}`).join('\n');
  /** Níveis 2 e 3. -> { habilidade, texto, anexos } ou { erro } */
  function abrir(nome, anexo) {
    const skill = todas().get(nome);
    if (!skill) return { erro: `Essa habilidade não existe. As que existem: ${[...todas().keys()].join(', ') || 'nenhuma'}.` };
    if (anexo === undefined) return { habilidade: nome, versao: skill.versao, texto: lerSkill(ler(path.join(pasta, nome, 'SKILL.md'))).corpo, ...(skill.anexos.length ? { anexos: skill.anexos } : {}) };
    if (!skill.anexos.includes(anexo)) return { erro: `${nome} não tem esse anexo. Os que tem: ${skill.anexos.join(', ') || 'nenhum'}.` };
    return { habilidade: nome, anexo, texto: ler(path.join(pasta, nome, anexo)).trim() };
  }
  return { abrir, lista: () => [...todas().values()], resumo };
}

module.exports = { CORPO_LINHAS, criarSkills, lerSkill };
