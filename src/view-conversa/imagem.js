/*
 * Mandar uma imagem na Conversa (0.11.19, item 19): colar, arrastar ou escolher um arquivo. Parte de src/view-conversa.js.
 * A imagem fica só na memória da tela até a pessoa mandar; o aviso de para onde ela vai aparece junto da miniatura, toda
 * vez. Ela é redesenhada aqui antes de sair: isso reduz o tamanho e tira os dados escondidos do arquivo (local, aparelho).
 */
(window.NexoPartes = window.NexoPartes || {})['view-conversa/imagem'] = function instalar(ctx) {
  const { $, C, box, input, openThinks, render } = ctx;
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const TIPOS = ['image/png', 'image/jpeg', 'image/webp'];
  const LADO_MAX = 1600;
  const PNG_MAX = 2500000; // letras: acima disso vira JPEG
  const ARQUIVO_MAX = 40 * 1024 * 1024;
  const file = $('cv-img-file');
  const strip = $('cv-img');

  ctx.imagem = null; // { dados } esperando a pergunta

  /** Redesenha a imagem num tamanho que ainda dá para ler e devolve o endereço data:. */
  async function preparar(blob) {
    const foto = await createImageBitmap(blob);
    try {
      const k = Math.min(1, LADO_MAX / Math.max(foto.width, foto.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(foto.width * k));
      canvas.height = Math.max(1, Math.round(foto.height * k));
      canvas.getContext('2d').drawImage(foto, 0, 0, canvas.width, canvas.height);
      const png = canvas.toDataURL('image/png');
      return png.length <= PNG_MAX ? png : canvas.toDataURL('image/jpeg', 0.9);
    } finally { foto.close(); }
  }

  function mostrar(imagem) {
    ctx.imagem = imagem;
    strip.hidden = !imagem;
    if (imagem) {
      $('cv-img-foto').src = imagem.dados;
      $('cv-img-aviso').textContent = t('cortex.conversa.imagem.aviso', { modelo: C.modelName(ctx.iaState?.visao?.id) });
    } else $('cv-img-foto').removeAttribute('src');
    render();
  }

  async function anexar(blob) {
    if (!blob || ctx.busy || ctx.connected === false) return;
    if (!ctx.iaState?.visao) { showToast?.(t('cortex.conversa.imagem.semQuemVeja')); return; }
    if (!TIPOS.includes(blob.type)) { showToast?.(t('cortex.conversa.imagem.formato')); return; }
    if (blob.size > ARQUIVO_MAX) { showToast?.(t('cortex.conversa.imagem.grande')); return; }
    try {
      mostrar({ dados: await preparar(blob) });
      input.focus();
    } catch { showToast?.(t('cortex.conversa.imagem.formato')); }
  }
  const imagemDe = (lista) => [...(lista || [])].find((f) => f.type.startsWith('image/'));

  /** Embaixo da fala da pessoa: o que foi lido na imagem, recolhido. */
  ctx.imagemHtml = (m) => {
    if (!m.imagem) return '';
    const chave = `i${m.at}`;
    const { programa, resumo, textos, medidas, modelo } = m.imagem;
    const linhas = [programa, resumo, ...textos.map((x) => `“${x}”`), ...medidas.map((x) => `${x.nome}: ${x.valor}`)].filter(Boolean);
    return `<details class="cv-think cv-lida" data-cv-think="${chave}"${openThinks.has(chave) ? ' open' : ''}><summary>${t('cortex.conversa.imagem.lida', { modelo: escapeHtml(C.modelName(modelo)) })}</summary><div class="cv-think-body">${linhas.map((l) => `<p>${escapeHtml(l)}</p>`).join('')}</div></details>`;
  };

  file.addEventListener('change', () => { const [f] = file.files; file.value = ''; void anexar(f); });
  input.addEventListener('paste', (event) => {
    const f = imagemDe(event.clipboardData?.files);
    if (!f) return;
    event.preventDefault();
    void anexar(f);
  });
  const trazImagem = (event) => [...(event.dataTransfer?.items || [])].some((i) => i.kind === 'file');
  const alvo = box.querySelector('.cv-main');
  alvo.addEventListener('dragover', (event) => { if (trazImagem(event)) { event.preventDefault(); alvo.classList.add('is-solta'); } });
  alvo.addEventListener('dragleave', (event) => { if (!alvo.contains(event.relatedTarget)) alvo.classList.remove('is-solta'); });
  alvo.addEventListener('drop', (event) => {
    alvo.classList.remove('is-solta');
    if (!trazImagem(event)) return;
    event.preventDefault();
    const f = imagemDe(event.dataTransfer.files);
    if (f) void anexar(f); else showToast?.(t('cortex.conversa.imagem.formato'));
  });
  box.addEventListener('click', (event) => {
    const acao = event.target.closest('[data-cv-img]')?.dataset.cvImg;
    if (acao === 'escolher' && !ctx.busy) file.click();
    if (acao === 'tirar') { mostrar(null); input.focus(); }
  });
  Object.assign(ctx, { tirarImagem: () => mostrar(null) });
};
