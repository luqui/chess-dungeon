# /// script
# dependencies = ["pillow"]
# ///
"""Makes the icons of the game for the web and for the apps from the picture of a level, and the one for shops from the loot."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).parent.parent
RES = ROOT / 'apps/android/app/src/main/res'
LEFT, TOP, SIDE = 455, 75, 500
DENSITIES = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}

level = Image.open(ROOT / 'levels/4.webp').convert('RGB')


def crop(size, margin=0.0):
    """The knight, with more of what is around it by a share of its side."""
    m = SIDE * margin
    box = (LEFT - m, max(0, TOP - m), LEFT + SIDE + m, max(0, TOP - m) + SIDE + 2 * m)
    return level.resize((size, size), Image.LANCZOS, box=box)


def masked(image, radius):
    mask = Image.new('L', [4 * n for n in image.size])
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, mask.width - 1, mask.height - 1), 4 * radius, fill=255)
    image = image.convert('RGBA')
    image.putalpha(mask.resize(image.size, Image.LANCZOS))
    return image


def product(size=512, height=400):
    """The golden knight in a warm light."""
    knight = Image.open(ROOT / 'loot/knight.webp').convert('RGBa')
    width = round(knight.width * height / knight.height)
    knight = knight.resize((width, height), Image.LANCZOS).convert('RGBA')
    sharp = knight.convert('RGB').filter(ImageFilter.UnsharpMask(2.2, 90, 2))
    light = Image.radial_gradient('L').resize((size, size)).point(lambda v: max(0, 255 - int(v * 1.45)))
    image = Image.composite(Image.new('RGB', (size, size), (112, 62, 24)), Image.new('RGB', (size, size), (22, 19, 15)), light)
    x, y = (size - width) // 2, (size - height) // 2
    shadow = Image.new('L', (size, size))
    ImageDraw.Draw(shadow).ellipse((x + 10, y + height - 26, x + width - 10, y + height + 12), fill=190)
    image.paste((8, 6, 5), (0, 0), shadow.filter(ImageFilter.GaussianBlur(9)))
    image.paste(sharp, (x, y), knight.getchannel('A'))
    return image


def save(image, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path, optimize=True)


for size in (192, 512):
    save(crop(size), ROOT / f'icons/icon-{size}.png')
save(product(), ROOT / 'icons/product.png')
save(crop(1024), ROOT / 'apps/ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png')
for name, scale in DENSITIES.items():
    side = round(48 * scale)
    save(masked(crop(side), side * 0.2), RES / f'mipmap-{name}/ic_launcher.png')
    save(masked(crop(side), side / 2), RES / f'mipmap-{name}/ic_launcher_round.png')
    # Android shows only the middle two thirds of this one.
    save(crop(round(108 * scale), 0.25), RES / f'mipmap-{name}/ic_launcher_foreground.png')
