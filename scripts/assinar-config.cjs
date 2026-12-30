/*
 * Configuração do electron-builder para a release assinada (0.11.21, fatia 21.6): a mesma build do package.json mais o
 * gancho que guarda e devolve o desinstalador. A build normal não passa por aqui. Ver scripts/assinar-windows.cjs.
 */
const { build } = require('../package.json');
const { gancho } = require('./assinar-windows.cjs');

module.exports = () => ({ ...build, win: { ...build.win, signtoolOptions: { signingHashAlgorithms: ['sha256'], sign: async (arquivo) => gancho(arquivo) } } });
