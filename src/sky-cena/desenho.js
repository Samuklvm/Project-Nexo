/*
 * O desenho do papel de parede padrão (Biome Flowers): um único programa WebGL que junta os cinco planos feitos por
 * dev/biome-flores/montar.py. Com `forca` em zero ele devolve a arte original, ponto por ponto; a animação entra por
 * cima disso. Tudo sai de senos (sem sorteio nem objeto novo por quadro).
 */
(function () {
  const VERTICE = 'attribute vec2 p; varying vec2 v; void main() { v = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5); gl_Position = vec4(p, 0.0, 1.0); }';

  // O cintilar de uma estrela (0 a 1) pela fase dela: apagada a maior parte do tempo, com lampejos. É o mesmo nos dois programas.
  const CINTILA = `
float cintila(float f) {
  float lento = 0.5 + 0.5 * sin(t * (1.1 + f * 1.9) + f * 57.0);
  float tremor = 0.5 + 0.5 * sin(t * (6.5 + f * 5.0) + f * 131.0);
  return lento * lento * (0.6 + 0.4 * tremor);
}`;

  const FRAGMENTO = `
precision highp float;
varying vec2 v;
uniform sampler2D ceu, terra, juncos, luzes, mapa;
uniform float t, forca, perto, estrelas, moscas;
uniform vec2 olhar, mouse;
const vec2 PX = vec2(1.0 / 1376.0, 1.0 / 768.0);
${CINTILA}

float sorte(vec2 p) { return fract(sin(dot(p, vec2(41.7, 289.3))) * 9371.13); }
float ruido(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(sorte(i), sorte(i + vec2(1.0, 0.0)), f.x), mix(sorte(i + vec2(0.0, 1.0)), sorte(i + 1.0), f.x), f.y);
}

// Rajada (0 a 1): frentes de vento que atravessam a tela da esquerda para a direita em uns 4 segundos.
float rajada(vec2 p) { return smoothstep(0.3, 0.78, ruido(vec2(p.x * 2.4 - p.y * 0.8 - t * 0.62, p.y * 2.6 + t * 0.07))); }

// Quanto o campo deita: a rajada empurra e o capim treme mais enquanto ela passa; sem ela, sobra uma brisa.
float vento(vec2 p, float r) {
  return r * 0.8 + sin(p.x * 11.0 + p.y * 6.0 - t * 2.3) * (0.16 + r * 0.16) + sin(p.x * 31.0 - p.y * 17.0 - t * 5.1) * (0.04 + r * 0.12) + sin(p.x * 83.0 + p.y * 47.0 - t * 8.3) * (0.012 + r * 0.03);
}

// Poeira de estrelas: pontinhos que faíscam em cima da Via Láctea e da nebulosa.
float poeira(vec2 p, float escala, float raio) {
  p *= vec2(1.79, 1.0) * escala;
  vec2 casa = floor(p);
  float s = sorte(casa);
  if (s > 0.34) return 0.0;
  vec2 d = fract(p) - 0.25 - 0.5 * vec2(sorte(casa + 7.0), sorte(casa + 19.0));
  return cintila(s * 2.9) * smoothstep(raio, raio * 0.3, length(d));
}

// Pétalas levadas pelo vento: uma por casa de uma grade que corre, cada fileira na sua velocidade.
float petala(float escala, float pressa, float tanto, float raio) {
  vec2 p = v * vec2(1.79, 1.0) * escala;
  p.y += sin(v.x * 5.0 - t * 0.8) * 0.35;
  float fila = floor(p.y);
  p.x -= t * pressa * (0.75 + 0.5 * sorte(vec2(fila, 3.0))) + sin(t * 0.5 + fila) * 0.5;
  vec2 casa = vec2(floor(p.x), fila);
  float s = sorte(casa);
  if (s > tanto) return 0.0;
  s *= 0.3 / tanto;
  float gira = t * (1.5 + s * 6.0) + s * 90.0;
  vec2 d = fract(p) - 0.5 - vec2(0.18 * sin(gira * 0.6), 0.22 * cos(gira * 0.43));
  d = mat2(cos(gira), -sin(gira), sin(gira), cos(gira)) * d;
  d.y *= 2.0 + 1.4 * sin(gira * 1.3);
  return smoothstep(raio, raio * 0.4, length(d)) * (0.5 + s * 1.6);
}

void main() {
  vec2 doMouse = (v - mouse) * vec2(1.79, 1.0);
  float chega = perto * exp(-dot(doMouse, doMouse) * 70.0);

  // Céu: quase parado, estrelas piscando cada uma no seu tempo, nebulosa respirando.
  vec2 uc = v + olhar * PX * 2.0;
  vec3 cor = texture2D(ceu, uc).rgb;
  vec3 mc = texture2D(mapa, uc).rgb;
  float pisca = cintila(mc.g);
  // A nebulosa corre devagar: duas nuvens de luz passando uma pela outra.
  float respira = ruido(uc * vec2(7.0, 9.0) + vec2(-t * 0.16, t * 0.05)) + ruido(uc * vec2(15.0, 17.0) + vec2(t * 0.13, t * 0.09)) - 1.0;
  if (v.y < 0.48) { // estrela apagada some na cor do céu em volta dela, em vez de virar um ponto escuro
    vec3 volta = (texture2D(ceu, uc + PX * vec2(5.0, 2.0)).rgb + texture2D(ceu, uc - PX * vec2(5.0, 2.0)).rgb + texture2D(ceu, uc + PX * vec2(-2.0, 5.0)).rgb + texture2D(ceu, uc - PX * vec2(-2.0, 5.0)).rgb) * 0.25;
    cor = mix(cor, min(cor, volta), forca * estrelas * min(mc.r * 3.0, 1.0) * 0.85 * (1.0 - pisca));
  }
  cor *= 1.0 + forca * (estrelas * mc.r * pisca * 0.9 + mc.b * respira * 0.55);
  if (v.y < 0.48) cor += forca * estrelas * (0.25 + mc.b) * (poeira(uc, 88.0, 0.12) * 0.8 + poeira(uc + 3.7, 47.0, 0.085)) * vec3(0.72, 0.86, 1.0);

  // Serra e campo: um plano só, que se curva mais quanto mais perto. A serra e as ruínas não balançam.
  float perto2 = smoothstep(0.42, 1.0, v.y);
  float pega = texture2D(mapa, v).b * smoothstep(0.47, 0.56, v.y);
  vec2 ut = v + olhar * PX * mix(4.0, 14.0, perto2);
  float sopro = rajada(v);
  float deita = vento(v, sopro);
  ut.x -= forca * PX.x * pega * (deita * 40.0 + chega * sign(doMouse.x) * min(abs(doMouse.x) * 90.0, 1.0) * 6.0);
  ut.y -= forca * PX.y * pega * (sin(v.x * 14.0 - t * 1.9) * 2.0 - deita * 5.0);
  vec4 chao = texture2D(terra, ut);
  vec3 mt = texture2D(mapa, ut).rgb;
  float flor = mt.r * smoothstep(0.44, 0.47, ut.y);
  float pulsa = sin(t * (0.45 + mt.g * 0.5) + mt.g * 41.0) * 0.15;
  chao.rgb *= 1.0 + forca * (flor * (pulsa + sopro * 0.55 + chega * 0.6) + sopro * smoothstep(0.46, 0.6, v.y) * 0.2);
  cor = mix(cor, chao.rgb, chao.a);

  // Névoa rolando com o vento por cima do campo, mais densa perto da serra.
  float bruma = ruido(vec2(v.x * 5.0 - t * 0.34, v.y * 13.0 + t * 0.05)) * 0.65 + ruido(vec2(v.x * 13.0 - t * 0.7, v.y * 31.0)) * 0.35;
  bruma = smoothstep(0.42, 0.85, bruma) * smoothstep(0.4, 0.49, v.y) * (1.0 - 0.75 * smoothstep(0.5, 0.85, v.y));
  cor += forca * bruma * vec3(0.06, 0.13, 0.16);

  // Juncos: presos embaixo, a ponta anda mais. São o plano mais perto de quem olha.
  float ponta = pow(clamp((1.0 - v.y) / 0.68, 0.0, 1.0), 1.5);
  float lufada = rajada(vec2(v.x, 0.75));
  float balanco = lufada * 26.0 + sin(t * 1.25 + v.x * 6.0) * (5.0 + lufada * 6.0) + sin(t * 3.1 + v.x * 17.0) * (1.0 + lufada * 3.0);
  vec2 uj = v + olhar * PX * 24.0;
  uj.x -= forca * PX.x * ponta * (balanco + chega * sign(doMouse.x) * 5.0);
  vec4 junco = texture2D(juncos, uj);
  cor = mix(cor, junco.rgb, junco.a);

  // Pólen e pétalas em três distâncias, só da linha do campo para baixo.
  float voa = petala(26.0, 3.2, 0.2, 0.09) * 0.5 + petala(10.0, 1.7, 0.3, 0.075) * 0.7 + petala(5.5, 1.5, 0.3, 0.07);
  cor += forca * voa * smoothstep(0.36, 0.56, v.y) * vec3(0.34, 0.66, 0.72);

  // Vagalumes da pintura: cada um acende, apaga e flutua em volta do próprio lugar.
  vec2 ul = v + olhar * PX * 16.0 + forca * moscas * PX * vec2(sin(t * 0.47 + v.x * 11.0) * 14.0, cos(t * 0.39 + v.x * 13.0 + v.y * 7.0) * 10.0);
  vec4 luz = texture2D(luzes, ul);
  float fase = (luz.a - 0.2) * 1.25;
  float acende = 0.72 + 0.5 * sin(t * (0.6 + fase * 0.8) + fase * 47.0);
  cor += luz.rgb * mix(1.0, acende, forca * moscas);

  gl_FragColor = vec4(cor, 1.0);
}`;

  // Lampejo das estrelas mais fortes da pintura: uma cruz de luz em cima de cada uma, que abre e fecha com o cintilar.
  const LAMPEJO_V = `
attribute vec4 e;
uniform float t, forca, estrelas, escala;
uniform vec2 olhar;
varying float luz, tom;
${CINTILA}
void main() {
  vec2 lugar = e.xy - olhar * vec2(2.0 / 1376.0, 2.0 / 768.0);
  float c = cintila(e.w);
  luz = c * forca * estrelas * (0.45 + e.z * 0.55);
  tom = fract(e.w * 7.0);
  gl_Position = vec4(lugar.x * 2.0 - 1.0, 1.0 - lugar.y * 2.0, 0.0, 1.0);
  gl_PointSize = (12.0 + e.z * e.z * 52.0) * (0.45 + c * 0.55) * escala;
}`;
  const LAMPEJO_F = `
precision mediump float;
varying float luz, tom;
void main() {
  vec2 d = abs(gl_PointCoord * 2.0 - 1.0);
  float some = max(0.0, 1.0 - length(d));
  vec2 x = abs(vec2(d.x - d.y, d.x + d.y)) * 0.707;
  float cruz = (0.03 / (d.x + 0.03) + 0.03 / (d.y + 0.03)) * some * some + 0.03 / (x.x + 0.03) * pow(some, 5.0) * 0.7;
  float halo = some * some * some * some;
  // Cada estrela tem a sua cor: azul, branca, dourada ou rosada.
  vec3 cor = tom < 0.4 ? vec3(0.5, 0.76, 1.0) : tom < 0.7 ? vec3(0.95, 0.97, 1.0) : tom < 0.88 ? vec3(1.0, 0.82, 0.52) : vec3(1.0, 0.66, 0.84);
  gl_FragColor = vec4(cor * luz * (cruz * 0.8 + halo * 0.75), 1.0);
}`;

  const PLANOS = ['ceu', 'terra', 'juncos', 'luzes', 'mapa'];
  const SOLTOS = ['t', 'forca', 'perto', 'estrelas', 'moscas', 'olhar', 'mouse'];

  function compila(gl, tipo, fonte) {
    const shader = gl.createShader(tipo);
    gl.shaderSource(shader, fonte);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`cena de fundo: ${gl.getShaderInfoLog(shader)}`);
    return shader;
  }

  function textura(gl, unidade, imagem) {
    gl.activeTexture(gl.TEXTURE0 + unidade);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const lado of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, lado, gl.CLAMP_TO_EDGE);
    for (const filtro of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, filtro, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, imagem);
  }

  function programa(gl, vertice, fragmento) {
    const feito = gl.createProgram();
    gl.attachShader(feito, compila(gl, gl.VERTEX_SHADER, vertice));
    gl.attachShader(feito, compila(gl, gl.FRAGMENT_SHADER, fragmento));
    gl.linkProgram(feito);
    if (!gl.getProgramParameter(feito, gl.LINK_STATUS)) throw new Error('cena de fundo: o programa não ligou');
    return feito;
  }

  function pontos(gl, numeros) {
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(numeros), gl.STATIC_DRAW);
    return buffer;
  }

  /**
   * Prepara a cena num canvas. `imagens` traz os cinco planos já decodificados e `estrelas` as mais fortes da pintura
   * (x, y, força e fase, em sequência). Devolve null sem WebGL na placa de vídeo (desenhar pelo processador custaria
   * caro demais para um fundo: fica a imagem parada).
   */
  function criar(canvas, imagens, estrelas) {
    const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'low-power', failIfMajorPerformanceCaveat: true });
    if (!gl) return null;
    const cena = programa(gl, VERTICE, FRAGMENTO);
    const lampejo = programa(gl, LAMPEJO_V, LAMPEJO_F);
    const tela = pontos(gl, [-1, -1, 3, -1, -1, 3]); // um triângulo maior que a tela: cobre tudo com um desenho só
    const ceu = pontos(gl, estrelas);
    const p = gl.getAttribLocation(cena, 'p');
    const e = gl.getAttribLocation(lampejo, 'e');
    gl.enableVertexAttribArray(p);
    gl.enableVertexAttribArray(e);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.useProgram(cena);
    PLANOS.forEach((nome, i) => { textura(gl, i, imagens[nome]); gl.uniform1i(gl.getUniformLocation(cena, nome), i); });
    const u = {};
    for (const nome of SOLTOS) u[nome] = gl.getUniformLocation(cena, nome);
    const l = {};
    for (const nome of ['t', 'forca', 'estrelas', 'escala', 'olhar']) l[nome] = gl.getUniformLocation(lampejo, nome);

    return {
      /** Um quadro. `q` é sempre o mesmo objeto, só com os números trocados. */
      quadro(q) {
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.useProgram(cena);
        gl.bindBuffer(gl.ARRAY_BUFFER, tela);
        gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
        gl.uniform1f(u.t, q.t);
        gl.uniform1f(u.forca, q.forca);
        gl.uniform1f(u.perto, q.perto);
        gl.uniform1f(u.estrelas, q.estrelas);
        gl.uniform1f(u.moscas, q.moscas);
        gl.uniform2f(u.olhar, q.olharX, q.olharY);
        gl.uniform2f(u.mouse, q.mouseX, q.mouseY);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        if (!q.estrelas || !q.forca) return;
        gl.useProgram(lampejo);
        gl.bindBuffer(gl.ARRAY_BUFFER, ceu);
        gl.vertexAttribPointer(e, 4, gl.FLOAT, false, 0, 0);
        gl.uniform1f(l.t, q.t);
        gl.uniform1f(l.forca, q.forca);
        gl.uniform1f(l.estrelas, q.estrelas);
        gl.uniform1f(l.escala, canvas.width / 1376);
        gl.uniform2f(l.olhar, q.olharX, q.olharY);
        gl.enable(gl.BLEND);
        gl.drawArrays(gl.POINTS, 0, estrelas.length / 4);
        gl.disable(gl.BLEND);
      },
      solta() { gl.getExtension('WEBGL_lose_context')?.loseContext(); }
    };
  }

  window.NexoFloresDesenho = { criar, PLANOS };
})();
