/*
 * Papel de parede do painel: céu noturno original (gerado aqui, sem imagem de terceiros) — gradiente, aurora, estrelas
 * com brilho, estrelas cadentes e o anel de órbita do Nexo. Servido como /painel/fundo.svg (a política de segurança
 * só aceita imagens do próprio servidor).
 */
/** Cor de uma estrela: a maioria branca, algumas azuladas e poucas quentes (sorteios na mesma ordem de antes). */
function starColor(rand) {
  if (rand() < 0.15) return 'bfe9ff';
  return rand() < 0.1 ? 'ffe6c2' : 'ffffff';
}

function starfield() {
  let seed = 20261110;
  const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const stars = [];
  for (let i = 0; i < 260; i += 1) {
    const x = Math.round(rand() * 1600);
    const y = Math.round(rand() * 900 * (0.35 + rand() * 0.65));
    const r = (rand() < 0.06 ? 1.6 + rand() : 0.4 + rand() * 0.9).toFixed(2);
    const o = (0.35 + rand() * 0.65).toFixed(2);
    stars.push(`<circle cx="${x}" cy="${y}" r="${r}" fill="#${starColor(rand)}" opacity="${o}"/>`);
  }
  const meteors = [[1180, 120, 260], [420, 70, 190], [1420, 300, 150], [760, 40, 120]].map(([x, y, len], i) => `<line x1="${x}" y1="${y}" x2="${x - len}" y2="${y + len * 0.42}" stroke="url(#meteor)" stroke-width="${i ? 1.4 : 2.2}" stroke-linecap="round" opacity="${i ? 0.55 : 0.85}"/><circle cx="${x}" cy="${y}" r="${i ? 1.6 : 2.4}" fill="#e9f7ff"/>`);
  return { stars: stars.join(''), meteors: meteors.join('') };
}
const SKY = starfield();
export const PANEL_WALLPAPER = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice">
<defs>
  <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#030616"/><stop offset=".55" stop-color="#0a1238"/><stop offset="1" stop-color="#151a52"/></linearGradient>
  <radialGradient id="glow" cx=".78" cy="-.05" r=".75"><stop offset="0" stop-color="#5a6cff" stop-opacity=".32"/><stop offset="1" stop-color="#5a6cff" stop-opacity="0"/></radialGradient>
  <radialGradient id="horizon" cx=".3" cy="1.15" r=".8"><stop offset="0" stop-color="#2fd4ff" stop-opacity=".22"/><stop offset="1" stop-color="#2fd4ff" stop-opacity="0"/></radialGradient>
  <linearGradient id="aurora1" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#3ee8c0" stop-opacity="0"/><stop offset=".35" stop-color="#3ee8c0" stop-opacity=".38"/><stop offset=".7" stop-color="#5ad7ff" stop-opacity=".3"/><stop offset="1" stop-color="#7b6cff" stop-opacity="0"/></linearGradient>
  <linearGradient id="aurora2" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#7b6cff" stop-opacity="0"/><stop offset=".45" stop-color="#9b7bff" stop-opacity=".3"/><stop offset="1" stop-color="#ff7bd5" stop-opacity="0"/></linearGradient>
  <linearGradient id="meteor" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity=".95"/><stop offset="1" stop-color="#5ad7ff" stop-opacity="0"/></linearGradient>
  <linearGradient id="ring" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5ad7ff" stop-opacity=".5"/><stop offset="1" stop-color="#7b6cff" stop-opacity=".08"/></linearGradient>
  <filter id="soft" x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur stdDeviation="28"/></filter>
  <filter id="twinkle"><feGaussianBlur stdDeviation=".6"/></filter>
</defs>
<rect width="1600" height="900" fill="url(#sky)"/>
<rect width="1600" height="900" fill="url(#glow)"/>
<rect width="1600" height="900" fill="url(#horizon)"/>
<g filter="url(#soft)"><path d="M-80 330 C 260 200, 520 360, 820 250 S 1380 120, 1700 230 L 1700 330 C 1380 240, 1100 380, 820 350 S 260 330, -80 430 Z" fill="url(#aurora1)"/><path d="M-80 470 C 300 380, 640 520, 980 420 S 1440 330, 1700 400 L 1700 470 C 1400 420, 1120 540, 900 500 S 300 470, -80 560 Z" fill="url(#aurora2)"/></g>
<g filter="url(#twinkle)">${SKY.stars}</g>
${SKY.meteors}
<g transform="translate(1340 760)" opacity=".75"><circle r="120" fill="#0d1440"/><circle r="120" fill="none" stroke="#5ad7ff" stroke-opacity=".25"/><ellipse rx="230" ry="46" fill="none" stroke="url(#ring)" stroke-width="3" transform="rotate(-16)"/><circle cx="-60" cy="-50" r="70" fill="#5a6cff" opacity=".12"/></g>
<path d="M0 900 L0 820 C 180 790, 300 840, 470 812 S 780 760, 980 800 S 1360 770, 1600 810 L 1600 900 Z" fill="#050820" opacity=".85"/>
</svg>`;
