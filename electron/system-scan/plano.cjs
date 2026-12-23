/*
 * O Raio-X e o plano de energia (0.11.20, item 66): o plano da pessoa nunca é editado. A primeira mudança cria uma cópia dele,
 * "Nexo — Ajustado (Equilibrado)", grava ali e ativa a cópia. Quando tudo volta ao que era, o plano de antes é ativado de novo.
 *
 * A cópia fica guardada para a próxima vez (uma por plano) e nunca é apagada aqui, porque o Diário e os perfis de jogo podem
 * apontar para ela. O desinstalador apaga. `guarda` lembra de qual plano cada cópia veio.
 */
'use strict';

const { t } = require('../../src/i18n.js');

const MAX_LEMBRADOS = 20;
const GUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** As opções em que os dois planos diferem, com o valor que `de` tem. */
const diferencas = (de, para) => Object.entries(de)
  .filter(([chave, valor]) => para[chave] && (para[chave].ac !== valor.ac || para[chave].dc !== valor.dc))
  .map(([chave, valor]) => { const [sub, ajuste] = chave.split('/'); return { sub, ajuste, ac: valor.ac, dc: valor.dc }; })
  .filter(({ sub, ajuste }) => GUID.test(sub) && GUID.test(ajuste || '')); // fora os apelidos do powercfg

function createPlanoDoRaioX({ energia, guarda = null, perfilValendo = () => false }) {
  const origens = () => {
    const lidas = Object.entries(guarda?.ler() || {}).filter(([copia, origem]) => GUID.test(copia) && GUID.test(origem));
    return Object.fromEntries(lidas.slice(-MAX_LEMBRADOS));
  };

  /** A cópia do plano ativo: a de antes, com os valores postos em dia, ou uma nova. */
  async function copiaDe(plano, planos, valores) {
    const lembradas = origens();
    const antiga = planos.find((p) => lembradas[p.guid] === plano.guid && energia.doNexo(p));
    if (antiga) {
      const recusados = await energia.gravar(antiga.guid, diferencas(valores, await energia.ler(antiga.guid)));
      if (!recusados.length) return antiga.guid;
    }
    const nova = await energia.copiar(plano.guid, `Nexo — Ajustado (${plano.name.slice(0, 60)})`, t('system.scan.plano.copia'));
    if (!nova) throw new Error(t('system.laboratorio.naoConseguiClonarPlanoEnergia'));
    guarda?.gravar({ ...lembradas, [nova]: plano.guid });
    return nova;
  }

  /** `mudancas`: [{ id, sub, setting, value }]. Devolve os ids que não foram gravados. */
  async function gravar(mudancas) {
    if (!mudancas.length) return [];
    const guid = await energia.ativo();
    const [planos, antes] = await Promise.all([energia.planos(), energia.ler(guid)]);
    const novas = mudancas.filter((m) => antes[`${m.sub}/${m.setting}`]?.ac !== m.value);
    if (!novas.length) return [];
    // Com o perfil de um jogo valendo, o plano ativo é o do jogo e some quando ele fecha: não é nele que se mexe.
    if (perfilValendo()) throw new Error(t('system.scan.erro.perfilDeJogo'));
    const ativo = planos.find((p) => p.guid === guid) || { guid, name: '' };
    const alvo = energia.doNexo(ativo) ? guid : await copiaDe(ativo, planos, antes);
    const recusados = await energia.gravar(alvo, novas.map((m) => ({ sub: m.sub, ajuste: m.setting, ac: m.value })));
    const origem = origens()[alvo];
    const voltou = origem && planos.some((p) => p.guid === origem) && await iguais(origem, alvo);
    await energia.ativar(voltou ? origem : alvo);
    return [...new Set(novas.filter((m) => recusados.includes(`${m.sub}/${m.setting}`)).map((m) => m.id))];
  }

  async function iguais(um, outro) {
    const [a, b] = await Promise.all([energia.ler(um), energia.ler(outro)]);
    return Object.keys(a).length > 0 && Object.keys(b).length > 0 && diferencas(a, b).length === 0;
  }

  return { gravar };
}

module.exports = { createPlanoDoRaioX };
