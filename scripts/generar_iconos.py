# Icono del CRM: el emblema de Grupo Gemex (los dos aros) redibujado en limpio sobre el rojo del logo.
# El logo disponible es de 225x66, demasiado chico para ampliarlo, así que las formas se trazan a mano
# siguiendo sus contornos. La segunda pieza es la primera girada 180 grados.
from PIL import Image, ImageDraw, ImageFilter
import math, sys
FONDO = (193, 43, 44)
F = 4; N = 1024 * F
def P(pts): return [(x * F, y * F) for x, y in pts]
capa = Image.new('L', (N, N), 0)
d = ImageDraw.Draw(capa)
cx, cy, R, r = 400, 453, 215, 137.5
def circ(rad): return [(cx - rad) * F, (cy - rad) * F, (cx + rad) * F, (cy + rad) * F]
def pt(rad, a): return (cx + rad * math.cos(math.radians(a)), cy + rad * math.sin(math.radians(a)))
d.pieslice(circ(R), 70, 300, fill=255)
d.ellipse(circ(r), fill=0)
# extremo superior
d.polygon(P([pt(R, 298), (524, 276), (549, 297), (572, 329), (569, 344), (546, 362), (517, 362), (498, 352), (480, 338), pt(r, 298)]), fill=255)
# travesaño de la G
d.polygon(P([pt(R, 72), (488, 648), (505, 636), (543, 606), (561, 579), (556, 567), (535, 549), (500, 517), (478, 496), (457, 478), (444, 475), (428, 487), (411, 508), (413, 524), (428, 536), (447, 548), (453, 563), (450, 575), pt(r, 72)]), fill=255)
suave = lambda im: im.filter(ImageFilter.GaussianBlur(F * 3)).point(lambda v: 255 if v > 127 else 0)
a = suave(capa)
b = a.rotate(180)
from PIL import ImageChops
mask = ImageChops.lighter(a, b).resize((1024, 1024), Image.LANCZOS)
maestro = Image.new('RGB', (1024, 1024), FONDO)
maestro.paste((255, 255, 255), (0, 0), mask)
maestro.save('icono-1024.png')
if len(sys.argv) > 1:
    out = '/Users/adrianurbina/Documents/CRM/gemex-dashboard/public/'
    for n, nombre in [(512, 'logo512.png'), (192, 'logo192.png'), (180, 'apple-touch-icon.png')]:
        maestro.resize((n, n), Image.LANCZOS).save(out + nombre, optimize=True)
    maestro.resize((64, 64), Image.LANCZOS).save(out + 'favicon.ico', sizes=[(16, 16), (32, 32), (48, 48), (64, 64)])
    # insignia de notificacion (Android): silueta blanca sobre transparente
    caja = mask.point(lambda v: 255 if v > 20 else 0).getbbox()
    em = mask.crop(caja); bw = 92; bh = round(em.height * bw / em.width)
    alfa = Image.new('L', (96, 96), 0); alfa.paste(em.resize((bw, bh), Image.LANCZOS), ((96 - bw) // 2, (96 - bh) // 2))
    ins = Image.new('RGBA', (96, 96), (255, 255, 255, 0)); ins.putalpha(alfa); ins.save(out + 'badge-96.png', optimize=True)
    print('guardados')
