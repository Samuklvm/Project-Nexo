# Credenciais do login com Google

Coloque aqui `google-oauth.json` (o JSON baixado do Google Cloud para um cliente OAuth do tipo **App para computador**). Ele entra no instalador como recurso e **não** deve ir para o Git (está no `.gitignore`). Passo a passo em `docs/LOGIN_GOOGLE.md`.

# Avisos por versão do Windows

`avisos-windows.json` vai para a CDN junto com as flags (`scripts/cdn-build.mjs`). O guardião contra o Windows Update (`electron/system/drift-guardian.cjs`) não põe de volta os ajustes citados aqui nos PCs com aquela versão. Para segurar um ajuste: `{ "build": "26100.4652", "ajustes": ["hags"] }` (só `"26100"` vale para todas as revisões, e `"*"` segura todos).
