#!/usr/bin/env python3
"""One wall of frames across the glens: wall.py <shots dir> <out.png> <moment regex> [columns]"""
import sys, re, glob, os
from PIL import Image, ImageDraw
d, out, rx = sys.argv[1:4]; cols = int(sys.argv[4]) if len(sys.argv) > 4 else 2
ids = 'corryvreckan cruachan lyon cuillin rannoch cairngorm coe nevis'.split()
tiles = []
for i in ids:
    f = [p for p in sorted(glob.glob(f'{d}/{i}/*.png')) if re.search(rx, os.path.basename(p))]
    if f: tiles.append((i, Image.open(f[0]).convert('RGB').resize((768, 432), Image.NEAREST)))
W = Image.new('RGB', (cols * 772, -(-len(tiles) // cols) * 450), 'white'); D = ImageDraw.Draw(W)
for n, (i, im) in enumerate(tiles):
    x, y = n % cols * 772, n // cols * 450; W.paste(im, (x, y + 16)); D.text((x + 4, y + 2), i, 'black')
W.save(out)
