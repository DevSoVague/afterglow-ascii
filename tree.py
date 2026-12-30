"""A silver flowering tree. Every petal has a persistent position and landing time."""
from functools import lru_cache
import numpy as np
from engine import blank, letters, glow, smooth, TAU


@lru_cache
def garden():
    rng = np.random.default_rng(71)
    wood, tips = [], []
    def branch(x, y, angle, length, width, depth):
        u = np.arange(0, length, 5)[:, None]
        v = np.arange(-width, width, 5)
        turn = angle + rng.uniform(-.38,.38) * u/length
        px = x + u*np.sin(turn) + v*np.cos(turn)
        py = y - u*np.cos(turn) + v*np.sin(turn)
        lighting = (.4 + .5*np.cos(v/width*2.5 + .8)) * (1 - .08*depth)
        wood.append(np.stack(np.broadcast_arrays(px, py, turn, lighting), -1).reshape(-1,4))
        ex, ey = px[-1].mean(), py[-1].mean()
        if depth == 0:
            tips.append((ex, ey))
            return
        for side in (-1,1):
            slope = np.clip(turn[-1,0] + side*rng.uniform(.25,.84), -1.55, 1.55)
            branch(ex, ey, slope, length*rng.uniform(.62,.81), width*.66, depth-1)
    branch(382, 770, -.18, 194, 44, 5)
    for i in range(5):
        branch(352, 585, -1.27 + i*.62, rng.uniform(105,152), 17, 4)
    centers = np.array(tips)
    centers[:,0] = np.clip(centers[:,0],65,649)
    centers[:,1] = np.clip(centers[:,1], 140, 610)
    clouds = centers[rng.integers(0,len(centers),14000)] + rng.normal(0, [29,25], (14000,2))
    x, y = clouds.T
    z = rng.uniform(0,1,len(x))
    start = rng.uniform(-2, 49,len(x))
    floor = 790 + 85*(z-.5) + rng.normal(0,12,len(x))
    speed = rng.uniform(65,130,len(x))
    stars = rng.uniform([5,5],[715,790],(180,2))
    return np.concatenate(wood).T, x,y,z,start,floor,speed,stars


def wind(x, y, t):
    wave = np.sin(t*1.3 + x*.018 + y*.009)
    gust = np.sin(t*2.4 - x*.012)
    return (wave*8 + gust*4) * smooth(735,230,y)


def falling(x, y, start, floor, speed, t):
    age = np.maximum(t-start, 0)
    flight = np.minimum(age, (floor-y) / speed)
    px = x + wind(x, y, t-flight) + flight*19 + 22*np.sin(flight*2.3 + x)*smooth(0,1,flight)
    py = y + flight*speed
    return px, py, flight, py >= floor-.01


def render(t):
    canvas = blank()
    wood, x,y,z,start,floor,speed,stars = garden()
    sx, sy = stars.T
    letters(canvas,sx,sy,".·+*",(65+48*np.sin(sx+t*2))[:,None]*[.8,.9,1],size=9)
    bx, by, twist, shade = wood
    letters(canvas, bx+wind(bx,by,t), by, "rootstem", shade[:,None]*[174,181,206], twist, 9)
    px, py, flight, settled = falling(x,y,start,floor,speed,t)
    light = (.14+.69*z) * (.67+.33*np.sin(x*.08+y*.13+z*9))
    light = np.where(flight>0, .58+.4*z, light)
    light *= np.where(settled,.78,1)
    order = np.argsort(z)
    letters(canvas,px[order],py[order],"o*+xe%a",light[order,None]*[244,235,255],
            z[order]*TAU+flight[order]*3.4,10,order)
    return glow(canvas,.65), f"{settled.sum():,} petals on the ground"
