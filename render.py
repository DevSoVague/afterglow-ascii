"""Render a still or a silent MP4. Run with --help for options."""
import argparse
from functools import lru_cache
import inspect
from pathlib import Path
import subprocess

from PIL import Image, ImageFont, ImageDraw

import tree, watch, flowers, sky, ink
from engine import W, H, FONT

SCENES = {
    "tree": (tree.render,20, [tree.wind,tree.falling,tree.render]),
    "watch": (watch.render,15, [watch.circle,watch.movement,watch.render]),
    "bouquet": (flowers.bouquet,15, [flowers.stalk,flowers.bloom,flowers.bouquet]),
    "aurora": (sky.render,16, [sky.curtain,sky.render]),
    "roses": (flowers.roses,15, [flowers.bloom,flowers.roses]),
    "ink": (ink.render,22, [ink.eclipse]),
}
OUTPUT = Path(__file__).parent / "renders"


@lru_cache
def panel(function, line, dark):
    lines, first = inspect.getsourcelines(function)
    bg, fg = ("#090d13","#dce6f3") if dark else ("#f9f9f9","#222222")
    muted = "#8393a6" if dark else "#666666"
    panel = Image.new("RGB",(W,1280-H),bg)
    draw = ImageDraw.Draw(panel)
    font = ImageFont.truetype(FONT, 15)
    small = ImageFont.truetype(FONT, 13)
    filename = Path(inspect.getfile(function)).name
    draw.text((24,16), filename+"   /   "+function.__name__+"()", font=font,fill=fg)
    draw.line((0,48,W,48),fill=muted)
    start = min(max(0,line-6),max(0,len(lines)-12))
    for row, source in enumerate(lines[start:start+12]):
        offset = start+row
        y = 60+row*23
        if offset==line:
            draw.rectangle((0,y-3,W,y+19),fill="#12332e" if dark else "#dcebe7")
            draw.rectangle((0,y-3,3,y+19),fill="#61d7b0")
        draw.text((22,y+1),str(first+offset),font=small,fill=muted)
        draw.text((72,y),source.rstrip()[:70],font=font,fill=fg)
    return panel


def frame(name, t, show_code=True):
    draw_scene, duration, functions = SCENES[name]
    image, status = draw_scene(t)
    art = Image.fromarray(image)
    if not show_code:
        return art
    position = t / duration * len(functions)
    function = functions[min(int(position),len(functions)-1)]
    line = int((position%1)*len(inspect.getsourcelines(function)[0]))
    dark = True
    footer = panel(function,line,dark).copy()
    draw = ImageDraw.Draw(footer)
    font = ImageFont.truetype(FONT, 14)
    color = "#a4d8c9" if dark else "#222222"
    draw.text((24,337),status,font=font,fill=color)
    draw.text((695,337),f"{t:05.2f} / {duration:02d} s",anchor="ra",font=font,fill=color)
    draw.rectangle((24,365,696,367),fill="#35414c")
    draw.rectangle((24,365,24+672*t/duration,367),fill="#65ddb5")
    result = Image.new("RGB",(W,1280))
    result.paste(art)
    result.paste(footer,(0,H))
    return result


def export(name, fps, show_code):
    duration = SCENES[name][1]
    suffix = "" if show_code else "-art"
    path = OUTPUT / (name+suffix+".mp4")
    temp = path.with_suffix(".part.mp4")
    cmd = ["ffmpeg","-loglevel","error","-y","-f","rawvideo","-pix_fmt","rgb24",
           "-s",f"{W}x{1280 if show_code else H}","-r",str(fps),"-i","-",
           "-c:v","libx264","-threads","3","-crf","17","-preset","fast",
           "-pix_fmt","yuv420p","-movflags","+faststart",str(temp)]
    with subprocess.Popen(cmd, stdin=subprocess.PIPE) as process:
        for i in range(duration*fps):
            process.stdin.write(frame(name,i/fps,show_code).tobytes())
        process.stdin.close()
        if process.wait():
            raise RuntimeError("FFmpeg export failed")
    temp.replace(path)
    print(path,flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("scene",choices=[*SCENES,"all"])
    parser.add_argument("--still",type=float,metavar="SECONDS")
    parser.add_argument("--fps",type=int,default=30)
    parser.add_argument("--art-only",action="store_true")
    args = parser.parse_args()
    if args.fps<1:
        parser.error("fps must be positive")
    OUTPUT.mkdir(exist_ok=True)
    for name in SCENES if args.scene=="all" else [args.scene]:
        if args.still is None:
            export(name,args.fps,not args.art_only)
        else:
            if not 0<=args.still<SCENES[name][1]:
                parser.error(f"{name} runs for {SCENES[name][1]} seconds")
            suffix = "-art" if args.art_only else ""
            path = OUTPUT / f"{name}-{args.still:g}{suffix}.png"
            frame(name,args.still,not args.art_only).save(path)
            print(path)


if __name__=="__main__":
    main()
