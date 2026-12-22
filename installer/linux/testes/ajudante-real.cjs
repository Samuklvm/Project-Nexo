/*
 * Confere o ajudante instalado, com o cliente de verdade do app. Roda dentro do processo que faz o papel do Nexo:
 *   "/opt/Nexo Device Care/nexo-device-care" ajudante-real.cjs <esperado> [montagem]
 * esperado: "autorizado" (o TRIM sai sem senha), "senha" (o polkit não libera) ou o motivo da recusa.
 * No CI, o node é copiado para o lugar do Nexo (.github/workflows/linux-helper.yml).
 */
const assert = require('node:assert/strict');
const path = require('node:path');
const { createAjudante } = require(path.join(__dirname, '..', '..', '..', 'electron', 'broker', 'ajudante-linux.cjs'));

async function main() {
  const [esperado, montagem] = process.argv.slice(2);
  const ajudante = createAjudante();
  if (esperado === 'autorizado' || esperado === 'senha') assert.equal(await ajudante.podeSozinho(), esperado === 'autorizado');
  if (montagem) {
    const feito = await ajudante.trim(montagem);
    console.log(JSON.stringify(feito));
    if (esperado === 'autorizado') assert.equal(feito.ok, true);
    else assert.deepEqual(feito, { ok: false, motivo: esperado === 'senha' ? 'autorizacao' : esperado, usarSenha: esperado !== 'sem-trim' });
  }
  console.log(`ok: ${esperado}${montagem ? ` em ${montagem}` : ''}`);
}

main().catch((erro) => { console.error(erro); process.exitCode = 1; });
