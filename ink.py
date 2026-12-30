"""An orbiting disc in ink."""
import cv2
import numpy as np
from engine import H, W, TAU, smooth


def eclipse(t):
    y,x = np.mgrid[:H,:W].astype(np.float32)
    x -= 360
    y -= 450
    a = np.arctan2(y,x)
    r = np.hypot(x,y)
    spin = a + 1.8*np.log1p(r*.02) - t*.65
    filaments = np.sin(27*spin)+np.sin(91*spin+r*.1)+np.sin(11*spin+np.cos(8*spin))
    rim = np.exp(-np.abs(r-134)/38)
    light = 22 + 226*rim + 37*filaments*(1-rim)
    light[r<130] = 0
    angle = .3+1.9*smooth(13,21,t)
    d = x*np.cos(angle)+y*np.sin(angle)-85
    streak = np.sin(d*.16+np.sin(y*.03))*14 + np.sin(d*.85+t)*7
    light = np.where(d>0, 41+streak+180*np.exp(-np.maximum(d,0)/26),light)
    return np.clip(light,0,255).astype(np.uint8)


def render(t):
    return cv2.cvtColor(eclipse(t),cv2.COLOR_GRAY2RGB), "ink  /  eclipse"
