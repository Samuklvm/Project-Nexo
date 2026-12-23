/*
 * As horas em que o Windows não reinicia sozinho (0.11.19, item 65). O Windows Update só reinicia fora das "horas
 * ativas", e quem joga à noite costuma ficar com o horário comercial. Aqui o Nexo olha os minutos que o Cortex guardou e
 * acha as 18 horas seguidas (o máximo que o Windows aceita) que cobrem o uso deste PC. Quem aplica é a pessoa, no Raio-X.
 *
 * Num PC que fica ligado o dia todo, "ligado" não diz quando ele é usado: aí conta o processador acima do repouso.
 *
 * janela(baldes) → { inicio, fim, cobertura, dias } ou null quando ainda não dá para saber.
 *   baldes: os de memory.minuteBuckets({ bucketMs: 1 h }): [{ t, n: { cpu }, s: { cpu } }]
 */
'use strict';

const HORAS = 18;
const DIAS_MIN = 7;
const COBRE = 0.9;        // as 18 h cobrem quase todo o tempo ligado: o PC desliga no resto do dia
const COBRE_USO = 0.85;

/** A melhor janela de 18 h num dia circular; empate fica com a que começa mais perto do primeiro uso. */
function melhor(pesos) {
  const total = pesos.reduce((a, b) => a + b, 0);
  if (!(total > 0)) return null;
  const soma = (inicio) => { let s = 0; for (let h = 0; h < HORAS; h += 1) { s += pesos[(inicio + h) % 24]; } return s; };
  const somas = pesos.map((_, inicio) => soma(inicio));
  const maior = Math.max(...somas);
  const empatados = somas.map((s, inicio) => ({ s, inicio })).filter(({ s }) => maior - s < total * 1e-9).map(({ inicio }) => inicio);
  // Sobra dos dois lados: a hora sem uso fica dividida antes e depois.
  const primeiro = empatados.find((h) => !empatados.includes((h + 23) % 24)) ?? empatados[0];
  const inicio = (primeiro + Math.floor((empatados.length - 1) / 2)) % 24;
  return { inicio, fim: (inicio + HORAS) % 24, cobertura: maior / total };
}

function janela(baldes) {
  const lidos = (Array.isArray(baldes) ? baldes : []).filter((b) => Number.isFinite(b?.t) && b.n?.cpu > 0);
  const dias = new Set(lidos.map((b) => new Date(b.t).toDateString())).size;
  if (dias < DIAS_MIN) return null;
  const somar = (peso) => { const horas = new Array(24).fill(0); for (const b of lidos) { horas[new Date(b.t).getHours()] += peso(b); } return horas; };
  const ligado = melhor(somar((b) => b.n.cpu));
  if (ligado.cobertura >= COBRE) return { ...ligado, dias };
  const medias = lidos.map((b) => b.s.cpu / b.n.cpu).sort((a, b) => a - b);
  const repouso = medias[Math.floor(medias.length * 0.25)] + 3; // 3 pontos acima do quarto mais calmo já é uso
  const uso = melhor(somar((b) => Math.max(0, b.s.cpu - repouso * b.n.cpu)));
  return uso && uso.cobertura >= COBRE_USO ? { ...uso, dias } : null;
}

/** Marca, na leitura do Raio-X, a opção que serve a este PC. Sem histórico ou com a escolha já certa, nada muda. */
function recomendar(scan, achado) {
  const item = scan?.items?.find((entry) => entry.id === 'activehours');
  if (!item?.available || !achado) return scan;
  const opcoes = item.options.map((o) => (o.values[1] === achado.inicio && o.values[2] === achado.fim ? { ...o, kind: 'recomendado' } : o));
  return { ...scan, items: scan.items.map((entry) => (entry === item ? { ...item, options: opcoes } : entry)) };
}

module.exports = { HORAS, janela, recomendar };
