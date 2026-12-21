/*
 * Preparo do pacote MSIX para a Microsoft Store (0.11.17, fatia 17.6c): uma configuração do electron-builder à parte,
 * que NÃO muda a build normal (o instalador NSIS por máquina continua sendo o do GitHub e do site).
 *   MSIX_IDENTITY_NAME=... MSIX_PUBLISHER="CN=..." npm run dist:msix
 * Os dois valores vêm do Partner Center (Identidade do produto). A Store assina o pacote, então ele não depende do
 * certificado do projeto e não esbarra no Controle Inteligente de Aplicativos. Nada aqui pede administrador (o manifesto
 * não pede elevação): no MSIX o serviço de sensores, o de ajustes e as tarefas elevadas não são instalados, e o app usa as
 * leituras sem elevação, as mesmas de quem instala sem ser administrador.
 */
const pkg = require('../package.json');

const IDENTITY = /^[A-Za-z0-9.-]{3,50}$/;
const PUBLISHER = /^CN=[^,]{1,200}(?:, ?[A-Z]{1,8}=[^,]{1,200}){0,8}$/;
/** Macro do electron-builder ("${nome}") montada em partes: não é texto de template do JavaScript. */
const macro = (nome) => '$' + '{' + nome + '}';
const IDIOMAS = ['pt-BR', 'en-US', 'es-ES', 'fr-FR', 'de-DE', 'it-IT', 'ja-JP', 'ko-KR', 'zh-CN', 'ru-RU'];

/** Configuração MSIX a partir da build do package.json; sem identidade válida, para com uma mensagem clara. */
function msixConfig(env = process.env) {
  const identityName = String(env.MSIX_IDENTITY_NAME || '');
  const publisher = String(env.MSIX_PUBLISHER || '');
  if (!IDENTITY.test(identityName)) throw new Error('MSIX_IDENTITY_NAME ausente ou inválido (copie do Partner Center, Identidade do produto).');
  if (!PUBLISHER.test(publisher)) throw new Error('MSIX_PUBLISHER ausente ou inválido (ex.: CN=00000000-0000-0000-0000-000000000000, do Partner Center).');
  const { nsis: _nsis, publish: _publish, linux: _linux, deb: _deb, ...base } = pkg.build;
  return {
    ...base,
    win: { ...base.win, extraResources: base.win.extraResources.filter((item) => item.to !== 'privilege-host'), target: [{ target: 'appx', arch: ['x64'] }], artifactName: `Nexo-${macro('version')}.${macro('ext')}` },
    appx: {
      identityName, publisher, publisherDisplayName: 'Samuklvm', applicationId: 'NexoDeviceCare', displayName: 'Nexo Device Care',
      backgroundColor: '#050818', showNameOnTiles: true, languages: IDIOMAS
    },
    publish: null
  };
}

// O electron-builder chama a função exportada (sem argumentos) ao ler --config.
module.exports = () => msixConfig();
module.exports.msixConfig = msixConfig;
module.exports.IDIOMAS = IDIOMAS;
