"""Deterministic held-noise paper/ink line boil for the KLAB panel study.
Creates transparent ProRes media only; timeline motion remains independently editable.
"""
from pathlib import Path
import math,subprocess,json
import numpy as np
from PIL import Image

ROOT=Path(__file__).resolve().parent
A=ROOT/'assets'
PAD=16

def field(rng,w,h,cell):
    sw=max(3,math.ceil(w/cell)+2);sh=max(3,math.ceil(h/cell)+2)
    samples=rng.normal(0,1,(sh,sw)).astype(np.float32)
    result=np.array(Image.fromarray(samples).resize((w+1,h+1),Image.Resampling.BICUBIC))
    result-=result.mean()
    return result/max(.001,result.std())

def warp(canvas,rng,amount):
    w,h=canvas.size
    dx=np.clip(amount*(.72*field(rng,w,h,100)+.28*field(rng,w,h,38)),-4.4,4.4)
    dy=np.clip(amount*(.72*field(rng,w,h,100)+.28*field(rng,w,h,38)),-4.4,4.4)
    # Same mesh coordinates shared by adjacent cells; no seams or frame-wide shake.
    def pt(x,y):return (float(x+dx[y,x]),float(y+dy[y,x]))
    mesh=[]
    for y in range(0,h,15):
        for x in range(0,w,15):
            X,Y=min(x+15,w),min(y+15,h)
            mesh.append(((x,y,X,Y),pt(x,y)+pt(x,Y)+pt(X,Y)+pt(X,y)))
    return canvas.transform(canvas.size,Image.Transform.MESH,mesh,Image.Resampling.BICUBIC,fillcolor=(0,0,0,0))

def make(name,start,end,changes,seed):
    source=Image.open(A/f'manga_lift_{name}_panel.png').convert('RGBA')
    sw,sh=source.size;w=sw+PAD*2+(sw%2);h=sh+PAD*2+(sh%2)
    canvas=Image.new('RGBA',(w,h));canvas.alpha_composite(source,(PAD,PAD))
    rng=np.random.default_rng(seed)
    target=A/f'manga_lift_{name}_line_boil_soft.mov'
    cmd=['ffmpeg','-hide_banner','-loglevel','error','-y','-f','rawvideo','-pixel_format','rgba','-video_size',f'{w}x{h}','-framerate','30000/1001','-i','-','-an','-c:v','prores_ks','-profile:v','4','-pix_fmt','yuva444p10le','-color_primaries','bt709','-color_trc','bt709','-colorspace','bt709',str(target)]
    proc=subprocess.Popen(cmd,stdin=subprocess.PIPE)
    states={start:canvas};out=canvas
    for f in range(start,end+2):
        if f in changes:
            out=warp(canvas,rng,0.75)
            states[f]=out
        proc.stdin.write(out.tobytes())
    proc.stdin.close()
    if proc.wait():raise RuntimeError('FFmpeg failed: '+str(target))
    # anchor exactly matches the original graphic's center despite even-size padding.
    return {'name':name,'path':str(target),'anchor':[PAD+sw/2,PAD+sh/2],'size':[w,h],'start':start,'end':end,'changes':changes,'amount_source_px':0.75,'seed':seed}

if __name__=='__main__':
    a=[2040,2050,2061,2070,2079,2091,2100,2109,2121,2130,2139,2151]
    b=[2160,2170,2180,2190,2199,2211,2220,2229]
    r=[make(name,start,end,changes,seed) for name,start,end,changes,seed in [
      ('grass',2034,2154,a,1001),('exam',2034,2154,a,1002),
      ('lottery',2154,2234,b,1003),('shisa',2154,2234,b,1004)]]
    (ROOT/'manga-line-boil-soft.json').write_text(json.dumps(r,ensure_ascii=False,indent=2),encoding='utf-8')
    print('Created four held-noise alpha assets')
