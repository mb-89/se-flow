import glob,io,os
from PIL import Image
t=0
for f in sorted(glob.glob('img/*.png')):
    im=Image.open(f).convert('RGB')
    if '.desktop.' in f: im=im.resize((1920,1350),Image.LANCZOS)
    else: im=im.resize((702,1519),Image.LANCZOS)
    b=io.BytesIO();im.save(b,'WEBP',quality=72,method=6)
    l=io.BytesIO();im.quantize(128,method=2,dither=0).convert('RGB').save(l,'WEBP',lossless=True,method=6)
    d=min(b,l,key=lambda x:len(x.getvalue())).getvalue()
    open(f[:-4]+'.webp','wb').write(d);t+=len(d)
print(t, len(glob.glob('img/*.webp')))
for f in ['instrument','paper']:
    im=Image.open(f'../{f}/shots/cockpit-list.desktop.light.png').convert('RGB').crop((0,0,1280,900));im=im.resize((960,675),Image.LANCZOS);im.save(f'img/{f}.webp',quality=75,method=6);print(os.path.getsize(f'img/{f}.webp'))
