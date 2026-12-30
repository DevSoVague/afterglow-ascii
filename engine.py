"""RGB drawing primitives. Scene coordinates use a 720 by 900 canvas."""
from functools import lru_cache
from pathlib import Path
import os

import cv2
import numpy as np
from numba import njit
from PIL import Image, ImageDraw, ImageFont

W, H = 720, 900
cv2.setNumThreads(1)
FONT = os.environ.get("ASCII_FONT", "/System/Library/Fonts/Menlo.ttc")
TAU = np.pi * 2


def smooth(a, b, x):
    u = np.clip((x - a) / (b - a), 0., 1.)
    return u * u * (3 - 2 * u)


def blank():
    return np.zeros((H, W, 3), np.uint8)


@lru_cache(maxsize=8)
def atlas(chars, size, rotations):
    font = ImageFont.truetype(FONT, size)
    side = size + 4
    masks = np.empty((len(chars), rotations, side, side), np.uint8)
    for i, ch in enumerate(chars):
        image = Image.new("L", (side, side))
        ImageDraw.Draw(image).text((side / 2, side / 2), ch, font=font, anchor="mm", fill=255)
        for j in range(rotations):
            masks[i, j] = np.asarray(image.rotate(-360*j/rotations, Image.Resampling.BICUBIC))
    return masks


@njit(cache=True)
def stamp(canvas, masks, xs, ys, indices, angles, colors):
    side = masks.shape[2]
    for i in range(len(xs)):
        x, y = int(xs[i] + .5) - side//2, int(ys[i] + .5) - side//2
        if x < 0 or y < 0 or x + side > canvas.shape[1] or y + side > canvas.shape[0]:
            continue
        mask = masks[indices[i], angles[i]]
        for dy in range(side):
            for dx in range(side):
                a = int(mask[dy, dx])
                if a:
                    for c in range(3):
                        old = int(canvas[y+dy, x+dx, c])
                        canvas[y+dy, x+dx, c] = (old*(255-a) + int(colors[i,c])*a+127)//255


def letters(canvas, x, y, text, color, angle=0, size=10, ids=None):
    """Stamp oriented glyphs in painter order. Stable IDs preserve text during reveals."""
    x, y = np.broadcast_arrays(x, y)
    n = x.size
    if not n:
        return
    rotations = 1 if np.ndim(angle) == 0 and angle == 0 else 24
    angles = np.rint(np.broadcast_to(angle, x.shape).ravel() * rotations/TAU).astype(np.int32) % rotations
    idx = np.arange(n) if ids is None else np.broadcast_to(ids, x.shape).ravel()
    rgb = np.broadcast_to(color, x.shape + (3,)).reshape(n, 3)
    stamp(canvas, atlas(text, size, rotations), x.ravel().astype(float), y.ravel().astype(float),
          (idx % len(text)).astype(np.int32), angles, np.clip(rgb, 0, 255).astype(np.uint8))


def glow(canvas, strength=.55):
    small = cv2.resize(canvas, (W//4, H//4), interpolation=cv2.INTER_AREA)
    blur = cv2.addWeighted(cv2.GaussianBlur(small, (0,0), 1.5), .65,
                           cv2.GaussianBlur(small, (0,0), 6), .65, 0)
    return cv2.addWeighted(canvas, 1, cv2.resize(blur, (W,H)), strength, 0)


def grid(rgb, ramp=" .:;!iltvxYXB#@", size=8, step=5):
    """Map light to glyph coverage while retaining a separate RGB value per cell."""
    intensity = np.clip(rgb.max(axis=2), 0, 1)
    index = np.rint(intensity**.65 * (len(ramp)-1)).astype(int)
    row, col = np.indices(intensity.shape)
    canvas = blank()
    letters(canvas, (col+.5)*step, (row+.5)*step, ramp,
            255 * np.clip(rgb / np.maximum(.09, intensity[...,None])**.6, 0, 1),
            size=size, ids=index)
    return canvas
