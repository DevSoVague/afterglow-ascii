"""An open movement assembled from concentric rows of type."""
from functools import lru_cache
import numpy as np
from engine import blank, letters, glow, smooth, TAU

GOLD = np.array([255,174,66])
SILVER = np.array([253,237,211])


@lru_cache
def ring(inner, outer):
    rows = [np.arange(max(1,round(TAU*r/5))) * TAU/max(1,round(TAU*r/5))
            for r in range(inner,outer,6)]
    return np.concatenate(rows), np.repeat(np.arange(inner,outer,6),list(map(len,rows)))


def circle(canvas, x, y, inner, outer, phase, color, tilt, reveal, teeth=0):
    a, r = ring(inner,outer)
    keep = a < TAU*reveal
    if teeth:
        keep &= ((r > outer-18) & ((r < outer-9) | (np.cos(a*teeth)>-.15))) | (
            np.abs(np.sin(a*3))*r < 8) | (r<17)
    theta = a[keep] + phase
    radius = r[keep]
    light = .63 + .32*np.cos(theta*2+.6) + .12*np.cos(radius*.27)
    letters(canvas,x+radius*np.cos(theta),y+radius*np.sin(theta)*tilt,
            "secondspringtorque0123456789",light[:,None]*color,theta+np.pi/2,9,np.flatnonzero(keep))


def movement(t):
    turn = t*1.2
    # Neighboring wheels share a tangential speed at the pitch circle.
    second = -turn * 24/18
    third = -second * 18/30
    return turn, second, third


def render(t):
    canvas = blank()
    tilt = .56 + .44*smooth(6,10,t)
    center = 472 - 22*smooth(6,10,t)
    band = smooth(7,10,t)
    y,x = np.mgrid[-440:441:6,-88:89:5]
    mask = (np.abs(y)>214) & (np.abs(x)<88)
    shade = (.29+.3*np.cos(x*.067)+.18*np.sin(y*.18)).clip(.14,.8)
    if band:
        letters(canvas,360+x[mask],center+y[mask]*band,"leatherweave",shade[mask,None]*SILVER*band,size=9)
    case = smooth(3.3,5.7,t)
    circle(canvas,360,center+82*(1-band),204,263,0,GOLD*.55,tilt,case)
    for i, ((dx,dy,r,teeth),angle) in enumerate(zip(
            [(-74,-67,84,24),(55,-32,66,18),(14,115,103,30)],movement(t))):
        build = smooth(i*1.25,2.1+i*1.25,t)
        y = center + dy*tilt + (1-band)*(i-1)*97
        circle(canvas,360+dx,y,1,r,angle,GOLD,tilt,build,teeth)
        circle(canvas,360+dx,y,2,15,angle,SILVER,tilt,build)
    lift = 1-smooth(6.2,9.2,t)
    cy = center - 210*lift
    circle(canvas,360,cy,191,245,0,SILVER*.85,tilt,smooth(5,7,t))
    circle(canvas,360,cy-50*lift,245,269,0,GOLD,tilt,smooth(5.6,7.9,t))
    for i in range(12):
        a = i*TAU/12
        r = np.arange(198,239,5)
        if t>6:
            letters(canvas,360+r*np.cos(a),cy+r*np.sin(a)*tilt,"I",GOLD,a,14)
    for i,length in enumerate([133,181,211]):
        a = [-2.58,-.58,2.2][i] + [.01,.04,.65][i]*max(0,t-8)
        r, width = np.mgrid[-25:length:4,-5:6:4]
        if i == 2:
            width = width[:,:1]*0
            r = r[:,:1]
        letters(canvas,360+r*np.cos(a)-width*np.sin(a),cy+(r*np.sin(a)+width*np.cos(a))*tilt,
                "time",SILVER*smooth(6,8,t),a,11)
    circle(canvas,360,cy,1,18,0,SILVER,tilt,smooth(7,8,t))
    return glow(canvas,.55), "movement  /  " + ("assembly" if t<9 else "running")
