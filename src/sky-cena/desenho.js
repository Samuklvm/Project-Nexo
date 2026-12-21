/*
 * O desenho do papel de parede padrão (Biome Flowers): um único programa WebGL que junta os cinco planos feitos por
 * dev/biome-flores/montar.py. Com `forca` em zero ele devolve a arte original, ponto por ponto; a animação entra por
 * cima disso. Tudo sai de senos (sem sorteio nem objeto novo por quadro).
 */
(function () {
  const VERTICE = 'attribute vec2 p; varying vec2 v; void main() { v = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5); gl_Position = vec4(p, 0.0, 1.0); }';

  const FRAGMENTO = `
precision highp float;
varying vec2 v;
uniform sampler2D ceu, terra, juncos, luzes, mapa;
uniform float t, forca, perto, estrelas, moscas;
uniform vec2 olhar, mouse;
const vec2 PX = vec2(1.0 / 1376.0, 1.0 / 768.0);

// Vento: ondas que atravessam o campo da esquerda para a direita, mais fortes quando passa uma rajada.
float vento(vec2 p) {
  float rajada = 0.6 + 0.4 * sin(p.x * 2.6 - t * 0.33) * sin(t * 0.13 + 1.7);
  return rajada * (sin(p.x * 9.0 + p.y * 5.0 - t * 1.05) * 0.6 + sin(p.x * 21.0 - p.y * 12.0 - t * 1.8) * 0.28 + sin(p.x * 43.0 + p.y * 29.0 - t * 2.6) * 0.12);
}

void main() {
  vec2 doMouse = (v - mouse) * vec2(1.79, 1.0);
  float chega = perto * exp(-dot(doMouse, doMouse) * 70.0);

  // Céu: quase parado, estrelas piscando cada uma no seu tempo, nebulosa respirando.
  vec2 uc = v + olhar * PX * 2.0;
  vec3 cor = texture2D(ceu, uc).rgb;
  vec3 mc = texture2D(mapa, uc).rgb;
  float pisca = sin(t * (0.5 + mc.g * 1.7) + mc.g * 57.0);
  float respira = sin(uc.x * 8.0 + t * 0.12) * sin(uc.y * 11.0 - t * 0.09 + 1.0);
  cor *= 1.0 + forca * (estrelas * mc.r * pisca * 0.55 + mc.b * respira * 0.32);

  // Serra e campo: um plano só, que se curva mais quanto mais perto. A serra e as ruínas não balançam.
  float perto2 = smoothstep(0.42, 1.0, v.y);
  float pega = texture2D(mapa, v).b * smoothstep(0.47, 0.56, v.y);
  vec2 ut = v + olhar * PX * mix(4.0, 14.0, perto2);
  ut.x -= forca * PX.x * pega * (vento(v) * 8.0 + chega * sign(doMouse.x) * min(abs(doMouse.x) * 90.0, 1.0) * 6.0);
  ut.y -= forca * PX.y * pega * sin(v.x * 14.0 - t * 0.9) * 1.2;
  vec4 chao = texture2D(terra, ut);
  vec3 mt = texture2D(mapa, ut).rgb;
  float flor = mt.r * smoothstep(0.44, 0.47, ut.y);
  float pulsa = sin(t * (0.45 + mt.g * 0.5) + mt.g * 41.0) * 0.15;
  float onda = pow(0.5 + 0.5 * sin(ut.x * 5.0 + ut.y * 11.0 - t * 0.42), 8.0) * 0.34;
  float neblina = sin(v.x * 6.0 - t * 0.1) * sin(v.x * 13.0 + v.y * 19.0 + t * 0.07) * smoothstep(0.42, 0.5, v.y) * smoothstep(0.72, 0.55, v.y);
  chao.rgb *= 1.0 + forca * (flor * (pulsa + onda + chega * 0.6) + neblina * 0.09);
  cor = mix(cor, chao.rgb, chao.a);

  // Juncos: presos embaixo, a ponta anda mais. São o plano mais perto de quem olha.
  float ponta = pow(clamp((1.0 - v.y) / 0.68, 0.0, 1.0), 1.5);
  float balanco = sin(t * 0.72 + v.x * 5.0) * 6.0 + sin(t * 1.55 + v.x * 9.0) * 2.0 + sin(t * 0.21) * 3.0;
  vec2 uj = v + olhar * PX * 24.0;
  uj.x -= forca * PX.x * ponta * (balanco + chega * sign(doMouse.x) * 5.0);
  vec4 junco = texture2D(juncos, uj);
  cor = mix(cor, junco.rgb, junco.a);

  // Vagalumes da pintura: cada um acende, apaga e flutua em volta do próprio lugar.
  vec2 ul = v + olhar * PX * 16.0 + forca * moscas * PX * vec2(sin(t * 0.47 + v.x * 11.0) * 9.0, cos(t * 0.39 + v.x * 13.0 + v.y * 7.0) * 7.0);
  vec4 luz = texture2D(luzes, ul);
  float fase = (luz.a - 0.2) * 1.25;
  float acende = 0.72 + 0.5 * sin(t * (0.6 + fase * 0.8) + fase * 47.0);
  cor += luz.rgb * mix(1.0, acende, forca * moscas);

  gl_FragColor = vec4(cor, 1.0);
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

  /**
   * Prepara a cena num canvas. `imagens` traz os cinco planos já decodificados. Devolve null sem WebGL na placa de
   * vídeo (desenhar pelo processador custaria caro demais para um fundo: fica a imagem parada).
   */
  function criar(canvas, imagens) {
    const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'low-power', failIfMajorPerformanceCaveat: true });
    if (!gl) return null;
    const programa = gl.createProgram();
    gl.attachShader(programa, compila(gl, gl.VERTEX_SHADER, VERTICE));
    gl.attachShader(programa, compila(gl, gl.FRAGMENT_SHADER, FRAGMENTO));
    gl.linkProgram(programa);
    if (!gl.getProgramParameter(programa, gl.LINK_STATUS)) throw new Error('cena de fundo: o programa não ligou');
    gl.useProgram(programa);
    // Um triângulo maior que a tela: cobre tudo com um desenho só.
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const p = gl.getAttribLocation(programa, 'p');
    gl.enableVertexAttribArray(p);
    gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    PLANOS.forEach((nome, i) => { textura(gl, i, imagens[nome]); gl.uniform1i(gl.getUniformLocation(programa, nome), i); });
    const u = {};
    for (const nome of SOLTOS) u[nome] = gl.getUniformLocation(programa, nome);

    return {
      /** Um quadro. `q` é sempre o mesmo objeto, só com os números trocados. */
      quadro(q) {
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.uniform1f(u.t, q.t);
        gl.uniform1f(u.forca, q.forca);
        gl.uniform1f(u.perto, q.perto);
        gl.uniform1f(u.estrelas, q.estrelas);
        gl.uniform1f(u.moscas, q.moscas);
        gl.uniform2f(u.olhar, q.olharX, q.olharY);
        gl.uniform2f(u.mouse, q.mouseX, q.mouseY);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      },
      solta() { gl.getExtension('WEBGL_lose_context')?.loseContext(); }
    };
  }

  window.NexoFloresDesenho = { criar, PLANOS };
})();
