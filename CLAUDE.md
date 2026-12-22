# Orientações para Claude Code

## Idiomas (i18n)

- Todo texto visível ao usuário usa `t('namespace.chave', vars)` (tela: `NexoI18n.t`; processo principal: `nx.tr`)
  ou os atributos `data-i18n`, `data-i18n-placeholder`, `data-i18n-aria-label` e `data-i18n-title`.
- Adicione chaves apenas em `locales/pt-BR/*.json` (common, settings, cortex, lab, imunidade, system). O português é a
  fonte única.
- Nunca edite os outros 9 idiomas manualmente (eles estão no `.claudeignore`); a sincronização ocorre via
  `npm run i18n:sync` (diff por hash, glossário em `locales/glossary.json` e uma API grátis). Use
  `npm run i18n:sync -- --dry-run` para ver o que está pendente.
- `tests/i18n-parity.test.cjs` falha se sobrar chave órfã, se a ordem mudar ou se um `{placeholder}` mudar em qualquer
  idioma. Chave ainda sem tradução passa: a tradução não segura as releases (`tests/helpers/traducao-parcial.cjs`), o app
  avisa quem usa o idioma (`src/i18n-parcial.js`) e o robô continua no PR seguinte.
- Ao mexer numa tela com texto fixo em português, passe esses textos para `locales/pt-BR/*.json` (regra do escoteiro).
