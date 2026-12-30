"""A periodic light field on a fixed grid of characters."""
import numpy as np
from engine import W, H, TAU, grid, glow, smooth, letters

DURATION = 16


def curtain(x, y, phase, offset, color):
    sway = .16*np.sin(y*4+phase+offset) + .06*np.sin(y*9-phase)
    center = .55 + offset*.14 + sway - .36*(1-y)
    distance = (x-center) / (.12+.055*np.cos(phase+y*3))
    folds = .65+.35*np.cos(18*distance + 5*np.sin(y*8+phase))
    brightness = np.exp(-distance**2)*folds*smooth(.18,.86,1-y)
    return brightness[...,None]*color


def render(t):
    phase = TAU*t/DURATION
    y,x = np.mgrid[:H:5,:W:5]
    x,y = x/W,y/H
    sky = curtain(x,y,phase,-1,[.15,1,.78])
    sky += curtain(x,y,phase,1,[.65+.3*np.sin(phase),.36,.99])
    sky += curtain(1-x,y,phase+.6,1.7,[.1,.76,.88])*.6
    horizon = .76+.065*np.sin(x*11)+.033*np.sin(x*29)+.012*np.sin(x*60)
    sky += np.exp(-((y-horizon)/.09)**2)[...,None]*[.29,.16,.06]
    valley = np.where(y<horizon,1.,.05)
    sky *= valley[...,None]
    water = np.exp(-np.abs(y-.89)*23)*(.4+.3*np.sin(y*510+x*15+phase))
    sky += water[...,None]*[.2,.38,.53]
    sky += np.exp(-np.abs(y-horizon)*50)[...,None]*[.15,.22,.31]
    canvas = grid(sky)
    rng = np.random.default_rng(31)
    sx,sy = rng.uniform([0,0],[W,H*.68],(290,2)).T
    letters(canvas,sx,sy,"..+*",(100+80*np.sin(sx+phase))[:,None]*[.8,.91,1],size=9)
    return glow(canvas,.78), "aurora  /  16 second loop"
