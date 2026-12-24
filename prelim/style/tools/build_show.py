import re,base64,json,glob,html
t=open('tokens.css').read()
light={};
def b64(f):return base64.b64encode(open(f,'rb').read()).decode()
shots={f[4:-5]:b64(f) for f in sorted(glob.glob('img/*.old.webp')+glob.glob('img/*.new.webp'))}
s=open('show.tpl.html').read()
C=[('Grounds',[('ground','the page'),('surface','cards, tables, keys'),('raised','group rows, code, the bottom line'),('hover','under the mouse')]),
('Lines',[('line','between rows'),('edge','around a key or a table'),('field','around a field')]),
('Text',[('fg','text'),('muted','second text')]),
('Meaning',[('signal','waits for you: words'),('signal-fill','waits for you: bar, mark, key'),('signal-soft','waits for you: ground'),('ok','done, blessed'),('ok-soft','its ground'),('warn','check it'),('warn-soft','its ground'),('bad','sent back, late, wrong'),('bad-soft','its ground'),('accent','a link, the focus, picked'),('accent-soft','its ground')]),
('Options and chart lines',[(f'hue-{i}',f'option {"ABCDEFGH"[i-1]}, line {i}') for i in range(1,9)])]
out=''
for h,l in C:
    out+=f'<h3>{h}</h3><div class="colours">'
    for n,m in l:
        out+=f'<div class="c"><div class="sw"><i style="background:var(--{n})"></i><i style="background:var(--{n})"></i></div><div><code>--{n}</code><small>{m}</small></div></div>'
    out+='</div>'
ty=''
for n,m,w in [('2xl','Title','heavy'),('xl','Title on a phone','heavy'),('lg','Chapter','heavy'),('md','Reading text','plain'),('base','Text of the cockpit','plain'),('sm','Head of a table, small keys','strong'),('xs','Page number, axis','plain')]:
    px=re.search(rf'--text-{n}: (\d+px)',t)[1]
    ty+=f'<div class="t"><code>--text-{n}<br>{px}</code><b style="font-size:var(--text-{n});font-weight:var(--{w})">{m}</b></div>'
p=open('../rig/pages/cockpit-statistics.phone.html').read();i=p.index('<svg',p.index('aria-label="Burn-down')-400);i=p.rindex('<svg',0,p.index('aria-label="Burn-down'));svg=p[i:p.index('</svg>',i)+6]
svg=re.sub(r' width="\d+" height="\d+"','',svg,1).replace(' tabindex="0"','')
for a,b in [('/*TOKENS*/',t),('<!--COLOURS-->',out),('<!--TYPE-->',ty),('<!--CHART-->',svg),('/*SHOTS*/',json.dumps(shots)),('IMG:instrument','data:image/webp;base64,'+b64('img/instrument.webp')),('IMG:paper','data:image/webp;base64,'+b64('img/paper.webp'))]:
    assert s.count(a)==1,a
    s=s.replace(a,b)
open('show.html','w').write(s);print(len(s))
