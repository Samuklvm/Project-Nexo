"""
Monta o papel de parede padrão (Biome Flowers) em planos que o app anima (src/sky-cena.js).

    pip install opencv-python-headless numpy
    python dev/biome-flores/montar.py <biome-flowers.webp> <pasta do biome-flowers-live-scene.zip aberto>

As 46 camadas do zip foram recoloridas e algumas saíram do lugar (as ruínas soltas, a serra do meio, a névoa), então
empilhá-las não devolve a arte. Aqui elas servem de MÁSCARA (o contorno está alinhado) e a cor vem sempre do original:
com a animação zerada, os planos somados dão o original de volta. O script confere isso no fim e falha se não der.

Saída:
  assets/wallpaper.webp              a imagem parada (o original ampliado)
  assets/scene/flores-camadas.js     os planos, em data: (o app roda em file://, e o WebGL recusa textura de arquivo)
    ceu     céu, continuado por trás da serra
    terra   serra, ruínas e campo, continuados por trás dos juncos (alfa: o recorte contra o céu)
    juncos  os juncos das bordas
    luzes   os vagalumes e rastros, em luz somada (alfa: a fase de cada um)
    estrelas  as mais fortes da pintura (x, y, força, fase), para o lampejo
    folhas    capim solto que dobra com o vento (x, y, altura, sorte, cor)
    mapa    R brilho (estrela/flor) · G fase de cada uma · B nebulosa (no céu) ou vento (na terra)
"""
import base64, glob, os, sys
import cv2
import numpy as np

ORIG, ZIP = sys.argv[1], sys.argv[2]
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
W, H = 2064, 1152  # 1,5x o original (1376 x 768)
cv2.setRNGSeed(7)


def alfa(*nomes):
    """Máscara (0..1) somada das camadas do zip com estes números ou nomes."""
    out = []
    for nome in nomes:
        achado = glob.glob(os.path.join(ZIP, 'layers', '*', f'{nome}*.png'))
        if len(achado) != 1:
            sys.exit(f'camada {nome}: esperava 1 arquivo, achei {len(achado)}')
        out.append(cv2.imread(achado[0], cv2.IMREAD_UNCHANGED)[..., 3])
    return np.max(out, 0).astype(np.float32) / 255


def amplia(img):
    return np.clip(cv2.resize(img, (W, H), interpolation=cv2.INTER_LANCZOS4 if img.ndim == 3 else cv2.INTER_CUBIC), 0, 255 if img.ndim == 3 else 1)


def preenche(img, mascara, raio=5):
    return cv2.inpaint(np.clip(img, 0, 255).astype(np.uint8), (mascara > 0).astype(np.uint8) * 255, raio, cv2.INPAINT_TELEA).astype(np.float32)


def dilata(m, n):
    return cv2.dilate(m.astype(np.float32), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (n * 2 + 1, n * 2 + 1)))


def borra(m, s):
    return cv2.GaussianBlur(m.astype(np.float32), (0, 0), s)


def fases(sementes):
    """Cada mancha ganha uma fase só dela, que vale também para o halo em volta (a mancha mais próxima manda)."""
    n, rotulos = cv2.connectedComponents(sementes.astype(np.uint8))
    _, perto = cv2.distanceTransformWithLabels((rotulos == 0).astype(np.uint8), cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    dono = np.zeros(perto.max() + 1, np.int32)
    dono[perto[rotulos > 0]] = rotulos[rotulos > 0]
    sorte = np.random.default_rng(11).random(n)
    return sorte[dono[perto]].astype(np.float32), n - 1


def separa(cima, fundo, a):
    """Cor do plano de cima para que cima*a + fundo*(1-a) devolva a imagem pedida."""
    a3 = a[..., None]
    return np.where(a3 > 0.02, np.clip((cima - fundo * (1 - a3)) / np.maximum(a3, 0.02), 0, 255), cima)


orig = cv2.imread(ORIG).astype(np.float32)
h, w = orig.shape[:2]
yy = np.mgrid[0:h, 0:w][0].astype(np.float32)
b, g, r = orig[..., 0], orig[..., 1], orig[..., 2]

# 1. Vagalumes: os pontos quentes do original (os do zip ajudam a achar os rastros), tirados do campo e guardados como luz.
quente = (yy > 300) & (r > 95) & (r > b * 1.04) & (r - borra(r, 14) > 26)
rastro = (alfa('sprite_golden_c', 'sprite_golden_f') > 0.12) & (r > b * 0.98) & (r - borra(r, 14) > 10)
nucleo = cv2.morphologyEx((quente | rastro).astype(np.uint8), cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
sprites = alfa('sprite_golden_c', 'sprite_golden_f') > 0.12
qn, qrot, _, _ = cv2.connectedComponentsWithStats(nucleo)
for i in range(1, qn):  # capim claro também é quente: só fica o que tem ponto de luz ou está nos sprites do zip
    peca = qrot == i
    if r[peca].max() < 185 and not (sprites & peca).any():
        nucleo[peca] = 0
mosca = dilata(nucleo, 6) > 0
limpo = np.minimum(preenche(orig, mosca), orig)
fase_luz, n_luz = fases(dilata(nucleo, 3) > 0)

# 2. Juncos: a máscara do zip já cai em cima do original.
juncos = alfa('41', '42', '43', '44', '45', '46')
sem_juncos = preenche(limpo, dilata(juncos > 0.04, 2), 7)

# 3. Recorte da serra e das ruínas contra o céu.
serra = alfa('13', '14')
gc = np.full((h, w), cv2.GC_PR_BGD, np.uint8)
gc[serra > 0.5] = cv2.GC_PR_FGD
gc[(yy > 322) & (serra <= 0.5)] = cv2.GC_PR_FGD
gc[yy < 215] = cv2.GC_BGD
gc[yy > 352] = cv2.GC_FGD
cv2.grabCut(borra(sem_juncos, 1.0).astype(np.uint8), gc, None, np.zeros((1, 65)), np.zeros((1, 65)), 8, cv2.GC_INIT_WITH_MASK)
terra = ((gc == cv2.GC_FGD) | (gc == cv2.GC_PR_FGD)).astype(np.uint8)
n, rot, info, _ = cv2.connectedComponentsWithStats(terra)
terra = (rot == 1 + np.argmax(info[1:, cv2.CC_STAT_AREA])).astype(np.uint8)
furos_n, furos, finfo, _ = cv2.connectedComponentsWithStats(1 - terra)
for i in range(1, furos_n):  # buraquinho na serra é ruído; os vãos dos arcos são grandes e ficam
    if finfo[i, cv2.CC_STAT_AREA] < 60:
        terra[furos == i] = 1
terra_a = borra(terra, 0.8)

# 4. Céu continuado por trás da serra (só uns 15 px aparecem quando os planos se mexem).
atras = dilata(terra, 3) > 0
ceu = preenche(sem_juncos, atras, 4)

# 5. Mapa: onde brilha, em que fase, onde o vento pega e onde a nebulosa respira.
luma = cv2.cvtColor(sem_juncos, cv2.COLOR_BGR2GRAY)
estrela = np.clip((luma - borra(luma, 5) - 9) / 60, 0, 1) * (1 - dilata(terra, 2))
flores = dilata(alfa('21', '23', '28', '30', '35', '36', '37') > 0.1, 9)
ciano = np.clip((np.minimum(sem_juncos[..., 0], sem_juncos[..., 1]) - sem_juncos[..., 2] - 45) / 120, 0, 1) * borra(flores, 5) * terra_a
fase_est, n_est = fases(estrela > 0.12)
# As flores do fundo se encostam: ali cada pico de brilho é uma flor. Na frente, cada mancha inteira é uma.
pico = borra(ciano, 1.0)
picos = (pico > 0.1) & (pico >= dilata(pico, 3) - 1e-6)
fase_flor, n_flor = fases(np.where(yy < 500, picos, borra(ciano, 1.5) > 0.42))
fase = np.where(terra > 0, fase_flor, fase_est)
# As mais fortes ganham um lampejo próprio, com a mesma fase do mapa: x, y, força e fase.
longe_da_serra = dilata(terra, 16) == 0  # o lampejo é desenhado por cima de tudo: não pode cair na frente da serra
qn, qrot, _, _ = cv2.connectedComponentsWithStats((estrela > 0.12).astype(np.uint8))
fortes = []
for i in range(1, qn):
    ys, xs = np.nonzero(qrot == i)
    peso = estrela[ys, xs]
    m = np.argmax(peso)
    if juncos[ys[m], xs[m]] < 0.02 and longe_da_serra[ys[m], xs[m]]:
        fortes.append((peso.sum(), xs[m], ys[m]))
escolhidas = []
for peso, x, y in sorted(fortes, reverse=True):
    if len(escolhidas) < 260 and all((x - a) ** 2 + (y - c) ** 2 > 15 ** 2 for _, a, c in escolhidas):
        escolhidas.append((peso, x, y))
topo = escolhidas[0][0]
estrelas = [n for peso, x, y in escolhidas for n in ((x + 0.5) / w, (y + 0.5) / h, min(1, (peso / topo) ** 0.5), round(fase_est[y, x] * 255) / 255)]
# Folhas de capim soltas por cima da pintura, nascendo entre as flores (nunca na frente de uma) e com a cor do lugar.
dado = np.random.default_rng(5)
tapa = (dilata(ciano > 0.25, 3) > 0) | (juncos > 0.3)
cor_do_chao = borra(sem_juncos, 3)
folhas = []
for _ in range(60000):
    x, y = dado.random() * w, 440 + (h + 14 - 440) * dado.random() ** 0.8
    alto = (9 + 62 * ((y - 440) / (h - 440)) ** 1.25) * (0.65 + 0.6 * dado.random())
    faixa = tapa[max(0, int(y - alto * 1.02)):min(h, int(y)), max(0, int(x - alto * 0.1)):min(w, int(x + alto * 0.75))]
    if faixa.size == 0 or faixa.any():
        continue
    tom = cor_do_chao[min(h - 1, int(y - alto * 0.3)), min(w - 1, int(x))][::-1] / 255 * dado.choice([0.4, 0.75, 1.25, 1.5])
    folhas.append((y, [round(x / w * 999, 1), round(y / h * 999, 1), round(alto), int(dado.random() * 999), *(int(min(1, c) * 999) for c in tom)]))
    if len(folhas) == 1500:
        break
folhas = [n for _, f in sorted(folhas, key=lambda f: f[0]) for n in f]  # as de trás primeiro
nebulosa = borra(alfa('02', '03', '04', '05'), 16)
frente = borra(alfa('31', '32', '33', '34', '35', '36', '37', '38'), 20)
vento = np.clip((yy - 345) / (h - 345), 0, 1) ** 1.15 * 0.7 + frente * 0.3 * (yy > 400)
vento = borra(vento, 10)
mapa = np.dstack([np.where(terra > 0, np.clip(vento, 0, 1), np.clip(nebulosa, 0, 1)), fase, np.maximum(estrela, ciano)])

# 6. Amplia e acerta a cor de cada plano para a soma devolver o original.
O = amplia(orig)
LIMPO = np.minimum(amplia(limpo), O)
JA = np.clip(amplia(juncos), 0, 1)
TA = np.clip(amplia(terra_a), 0, 1)
CEU = amplia(ceu)
SJ = amplia(sem_juncos)
visivel = (JA < 0.004)[..., None]
SJ = np.where(visivel, LIMPO, SJ)
CEU = np.where((TA < 0.004)[..., None], SJ, CEU)
TERRA = separa(SJ, CEU, TA)
CAMPO = TERRA * TA[..., None] + CEU * (1 - TA[..., None])
JUNCOS = separa(LIMPO, CAMPO, JA)
LUZES = O - LIMPO
FASE_LUZ = cv2.resize(fase_luz, (W, H), interpolation=cv2.INTER_NEAREST)


def webp(img, q):
    ok, dado = cv2.imencode('.webp', np.clip(np.rint(img), 0, 255).astype(np.uint8), [cv2.IMWRITE_WEBP_QUALITY, q])
    if not ok:
        sys.exit('falhou ao gravar o webp')
    return dado.tobytes()


def com_alfa(cor, a):
    return np.dstack([cor, a * 255])


# Onde o alfa é zero a cor não aparece, mas o vizinho a usa ao interpolar: o alfa mínimo 1/255 segura o codificador.
planos = {
    'ceu': webp(CEU, 93),
    'terra': webp(com_alfa(TERRA, np.maximum(TA, 1 / 255) * (np.mgrid[0:H, 0:W][0] > H * 0.24)), 93),
    'juncos': webp(com_alfa(JUNCOS, np.where(dilata(JA > 0, 3) > 0, np.maximum(JA, 1 / 255), 0)), 92),
    'luzes': webp(com_alfa(LUZES, 0.2 + 0.8 * FASE_LUZ), 92),
    'mapa': webp(mapa * 255, 101),  # acima de 100 é sem perda
}

# 7. Conferência com os arquivos já comprimidos: parado, tem que ser o original.
lido = {k: cv2.imdecode(np.frombuffer(v, np.uint8), cv2.IMREAD_UNCHANGED).astype(np.float32) for k, v in planos.items()}
soma = lido['ceu'][..., :3]
for k in ('terra', 'juncos'):
    a = lido[k][..., 3:] / 255
    soma = lido[k][..., :3] * a + soma * (1 - a)
soma = np.clip(soma + lido['luzes'][..., :3], 0, 255)
dif = np.abs(soma - O).mean(2)
print(f'vagalumes {n_luz} · estrelas {n_est} · flores {n_flor}')
print(f'parado x original: diferença média {dif.mean():.2f} de 255, 99,9% abaixo de {np.percentile(dif, 99.9):.1f}, pior {dif.max():.0f}')
print({k: f'{len(v) // 1024} KB' for k, v in planos.items()})
if dif.mean() > 2 or np.percentile(dif, 99.9) > 20:
    sys.exit('os planos não devolvem o original')

saida = os.environ.get('BIOME_DEBUG')
if saida:
    fundo = np.full((H, W, 3), (90, 40, 90), np.float32)
    for k in ('terra', 'juncos'):
        a = lido[k][..., 3:] / 255
        cv2.imwrite(f'{saida}/p-{k}.png', lido[k][..., :3] * a + fundo * (1 - a))
    cv2.imwrite(f'{saida}/p-ceu.png', lido['ceu'])
    cv2.imwrite(f'{saida}/p-luzes.png', lido['luzes'][..., :3])
    cv2.imwrite(f'{saida}/p-mapa.png', lido['mapa'])
    cv2.imwrite(f'{saida}/p-soma.png', soma)
    cv2.imwrite(f'{saida}/p-dif.png', np.clip(dif * 8, 0, 255))

with open(os.path.join(ROOT, 'assets', 'wallpaper.webp'), 'wb') as f:
    f.write(webp(O, 93))
with open(os.path.join(ROOT, 'assets', 'scene', 'flores-camadas.js'), 'w', newline='\n') as f:
    f.write('/* Gerado por dev/biome-flores/montar.py: não editar. */\nwindow.NexoFloresCamadas = {')
    f.write(','.join(f"{k}:'data:image/webp;base64,{base64.b64encode(v).decode()}'" for k, v in planos.items()))
    f.write(',estrelas:[' + ','.join(f'{n:.4g}' for n in estrelas) + '],folhas:[' + ','.join(f'{n:g}' for n in folhas) + ']};\n')
