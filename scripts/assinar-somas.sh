#!/usr/bin/env bash
# Assina o SHA256SUMS.txt da release com a chave GPG do projeto (0.11.21, fatia 21.6).
#   GPG_PRIVATE_KEY="$(cat chave.asc)" GPG_PASSPHRASE=... scripts/assinar-somas.sh SHA256SUMS.txt
# Cria <arquivo>.asc (assinatura separada) e nexo-release-key.asc (chave pública) na pasta do arquivo, e confere a
# assinatura num chaveiro novo, só com a chave pública, como quem baixou faria. A chave privada vive numa pasta
# temporária, apagada no fim.
set -euo pipefail
umask 077

arquivo=${1:?informe o arquivo a assinar}
[[ -f "$arquivo" ]] || { echo "Não achei $arquivo." >&2; exit 1; }
[[ -n "${GPG_PRIVATE_KEY:-}" ]] || { echo 'Falta GPG_PRIVATE_KEY.' >&2; exit 1; }

pasta=$(cd "$(dirname "$arquivo")" && pwd)
publica="$pasta/nexo-release-key.asc"
trabalho=$(mktemp -d)
limpar() {
  gpgconf --homedir "$trabalho/assina" --kill all 2>/dev/null || true
  gpgconf --homedir "$trabalho/confere" --kill all 2>/dev/null || true
  rm -rf "$trabalho"
}
trap limpar EXIT
mkdir "$trabalho/assina" "$trabalho/confere"

gpg() { command gpg --batch --yes --quiet --no-tty "$@"; }

printf '%s\n' "$GPG_PRIVATE_KEY" | gpg --homedir "$trabalho/assina" --pinentry-mode loopback --passphrase-fd 3 --import 3<<<"${GPG_PASSPHRASE:-}"
digital=$(gpg --homedir "$trabalho/assina" --with-colons --list-secret-keys | awk -F: '$1 == "fpr" { print $10; exit }')
[[ -n "$digital" ]] || { echo 'GPG_PRIVATE_KEY não traz uma chave privada.' >&2; exit 1; }

gpg --homedir "$trabalho/assina" --pinentry-mode loopback --passphrase-fd 3 --local-user "$digital" \
  --armor --digest-algo SHA512 --output "$arquivo.asc" --detach-sign "$arquivo" 3<<<"${GPG_PASSPHRASE:-}"
gpg --homedir "$trabalho/assina" --armor --export "$digital" > "$publica"

gpg --homedir "$trabalho/confere" --import "$publica"
gpg --homedir "$trabalho/confere" --trust-model always --verify "$arquivo.asc" "$arquivo"
echo "Assinado com a chave $digital."
