/*
 * Processo principal · cópias de antes de mudar (v0.11.18, item 60): liga electron/snapshots/ ao app. Quem muda o
 * sistema chama nx.copias.guardar(...) logo antes; a tela só lista e abre a pasta.
 */
const { app, shell } = require('electron');
const fs = require('fs/promises');
const path = require('path');
const { MANTER, createCopias } = require('../snapshots/copias.cjs');

module.exports = function instalar(nx) {
  const { errorLog, registerIpcHandler, runCode } = nx;
  const t = (chave, texto, vars = null) => nx.tr(`system.copies.${chave}`, vars, texto);

  /** O LEIA-ME da pasta: quem abre pode estar com o Nexo quebrado, então o passo a passo fica no próprio arquivo. */
  function textos({ reg, pow, at }) {
    const linhas = [t('title', 'Cópia do Nexo Device Care, feita em {when}', { when: new Date(at).toLocaleString(nx.i18nMain?.locale || 'pt-BR') }), '',
      t('what', 'Aqui estão os valores que o Windows tinha antes de o Nexo mudar. O jeito normal de desfazer é pelo Nexo, em Atividade. Use esta pasta só se o Nexo não abrir.'), ''];
    if (reg) linhas.push(t('reg', 'antes.reg: abra com dois cliques e confirme. Só volta o que o Nexo mudou; depois, reinicie o PC.'));
    if (pow) linhas.push(t('pow', 'plano.pow: o plano de energia inteiro. No Prompt de Comando, dentro desta pasta: powercfg /import "%CD%\\plano.pow"'));
    linhas.push(t('json', 'copia.json: a lista completa, inclusive o que não cabe num arquivo .reg (DNS, placa de rede, memória virtual).'), '',
      t('local', 'Nada desta pasta sai do seu PC. O Nexo guarda as {keep} cópias mais novas.', { keep: MANTER }), '');
    return linhas.join('\r\n');
  }

  const copias = createCopias({
    fs, path, dir: path.join(app.getPath('userData'), 'copias'), textos,
    run: (file, args) => runCode(file, args, 5000),
    registrar: (texto) => errorLog.record({ source: 'principal', level: 'aviso', message: `Cópias: ${texto}` })
  });
  registerIpcHandler('copies:list', () => copias.listar());
  registerIpcHandler('copies:open-folder', async () => {
    await fs.mkdir(copias.dir, { recursive: true });
    return { ok: !(await shell.openPath(copias.dir)) };
  });
  Object.assign(nx, { copias });
};
