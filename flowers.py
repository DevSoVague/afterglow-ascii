"""Layered petal surfaces shared by the bouquet and the luminous rose study."""
from functools import lru_cache
import numpy as np
import cv2
from engine import blank, letters, glow, smooth, grid, TAU, H, W

PALETTE = np.array([[248,56,90],[255,149,189],[255,237,218],[218,36,64]])


@lru_cache
def petals():
    layer, petal, v, u = np.mgrid[0:5,0:7,-1:1.01:.1,0:1.01:.05]
    angle = (petal + layer*.47) * TAU/7
    return layer/4, angle, v, u


def bloom(x, y, radius, opening, t):
    layer, a, v, u = petals()
    spread = (.17+.83*opening) * (.28+.72*layer)
    tip = np.sin(np.pi*u*.48)
    curl = np.sin(4*v+3*a+t*.9)*u**3
    r = radius*(.025+spread*(.92*tip+.075*curl-.21*v**2))
    theta = a + .66*v + .65*u + .48*layer
    px = x + r*np.cos(theta)
    py = y + r*np.sin(theta)*.87 - radius*(1-opening)*(.75*u+.22)
    shade = .16+.58*u+.19*np.cos(theta+1.5)+.14*curl
    shade += .36*np.exp(-((u-.95)/.07)**2)
    shade *= .9+.1*np.cos(14*u+3*v)
    return px, py, theta, shade.clip(.1,1.25)


def stalk(canvas, x, y, progress, index):
    s = np.linspace(0,progress,155)
    px = 360 + (x-360)*s + np.sin(s*np.pi)*42*np.sin(index)
    py = 851 + (y-851)*s
    letters(canvas,px[:,None]+np.arange(-4,5,4),py[:,None],"ivy",[47,149,99],size=9)
    for start, side in ((.27,1),(.52,-1),(.71,1)):
        if start>=progress:
            continue
        i = int(start/progress*154)
        u,v = np.mgrid[0:1:.04,-1:1:.17]
        reach = smooth(start,start+.26,progress)
        dx = side*reach*u*75
        dy = reach*(-86*u+v*19*np.sin(np.pi*u))
        light = (.48+.43*np.cos(3*v))*np.sin(.7+u)
        letters(canvas,px[i]+dx,py[i]+dy,"leaf",light[...,None]*[90,215,151],side*.7,8)
    return px[-1],py[-1]


def bouquet(t):
    canvas = blank()
    positions = [(235,203),(478,195),(363,127),(145,332),(566,336),(407,356),
                 (223,426),(500,486),(327,515),(361,307),(128,502),(587,521)]
    gather = smooth(10,12.7,t)
    flowers = []
    for i,(x,y) in enumerate(positions):
        x = 360+(x-360)*(1-.18*gather)
        y -= 25*gather
        progress = smooth(i*.13,4.2+i*.17,t)
        px,py = stalk(canvas,x,y,progress,i)
        flowers.append((px,py,i,progress))
    for x,y,i,growth in flowers:
        if growth<.75:
            continue
        opening = smooth(5.1+i*.32,7.9+i*.32,t)
        size = (82+16*np.sin(i*3.1))*smooth(.75,1,growth)
        px,py,angle,shade = bloom(x,y,size,opening,t)
        color = PALETTE[i%4]
        for layer in range(4,-1,-1):
            letters(canvas,px[layer],py[layer],"rose@o",shade[layer,...,None]*color,angle[layer],8)
    if gather>0:
        u,v = np.mgrid[0:1:.018,-1:1:.022]
        x = 360+v*(43+193*u)*gather
        y = 762-196*u-34*np.abs(v)*u
        light = (.52+.28*np.cos(v*11+u*4)) * gather
        letters(canvas,x,y,"/|;",light[...,None]*[244,182,202],v*.6,9)
        for side in [-1,1]:
            x = 360+side*u*112*gather
            y = 762+np.sin(u*np.pi)*(v*35-12)
            letters(canvas,x,y,"RIBBON",np.array([238,41,76])*gather,size=9)
            x = 360+side*(u*72+v*15)*gather
            y = 762+u*90
            letters(canvas,x,y,"RIBBON",np.array([181,26,58])*gather,size=9)
    return glow(canvas,.58), "garden  /  " + ("tying ribbon" if gather else "opening buds" if t>5 else "growing")


def roses(t):
    field = blank()
    for i,(x,y) in enumerate([(446,235),(244,398),(450,570)]):
        progress = smooth(i*.38,2.5+i*.38,t)
        if progress==0:
            continue
        cv2.line(field,(350,885),(x,y),(56,126,82),9)
        px,py,a,light = bloom(x,y,158*progress,1,t)
        tint = np.array([250,113,155]) + np.array([0,45,16])*np.sin(t*.82+i)
        rgb = np.clip(light[...,None]*tint,0,255).astype(np.uint8)
        points = np.stack([px,py],-1).astype(np.int32)
        for layer in range(4,-1,-1):
            for p,c in zip(points[layer].reshape(-1,21,2),rgb[layer].reshape(-1,21,3)):
                cv2.polylines(field,[p],False,c[10].tolist(),3,cv2.LINE_AA)
                cv2.line(field,tuple(p[-2]),tuple(p[-1]),c[-1].tolist(),3,cv2.LINE_AA)
        for j in range(9):
            s = np.linspace(0,1,70)
            theta = j*TAU/9+np.sin(6*s+t+j)*.48
            r = (108+65*np.sin(s*np.pi)+24*np.sin(s*9+t))*progress
            line = np.stack([x+r*np.cos(theta),y+r*np.sin(theta)],-1).astype(np.int32)
            cv2.polylines(field,[line],False,(255,175,208),2,cv2.LINE_AA)
    image = grid(cv2.resize(field,(W//4,H//4),interpolation=cv2.INTER_AREA)/255,step=4,size=7)
    return glow(image,1.15), "rose light  /  three studies"
