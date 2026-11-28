import asyncio, json, re, sys
from playwright.async_api import async_playwright
items = json.load(open('out/raw.json'))
ACC = {'celula':'célula','organulos':'orgánulos','organo':'órgano','organos':'órganos','atomos':'átomos','atomo':'átomo','moleculas':'moléculas','macromoleculas':'macromoléculas','mas':'más','alla':'allá','proteina':'proteína','energia':'energía','fision':'fisión','cigoto':'cigoto','senales':'señales','adn':'ADN','pro':'procariota','euc':'eucariota','eu':'eucariota','balanza':'balanza','bano':'baño','maria':'maría','ecologia':'ecología','citoplasma':'citoplasma','nucleo':'núcleo','origenes':'orígenes','anio':'año','lamina':'lámina','paso':'paso','superficie':'superficie','invisible':'invisible','ori':'origen','div':'diferenciación','ven':'ventajas','col':'colonias','niv':'','lab':'','uni':'unicelulares','pluri':'pluricelulares','mendel':'Mendel','hooke':'Hooke','leeuwenhoek':'Leeuwenhoek','redi':'Redi','tipos':'tipos'}
def name(i):
    w=[ACC.get(x,x) for x in i.split('-')]
    s=' '.join(x for x in w if x).strip()
    return s[:1].upper()+s[1:]
def group(i):
    if i.startswith('lab-'): return 'Laboratorio'
    if i.startswith(('celula-','tipos-')): return 'Célula'
    if i.startswith(('nivel-','niv-')): return 'Niveles de organización'
    if i.startswith(('uni-','pluri-','div-','ven-','ori-','col-')): return 'Uni y pluricelulares'
    return 'Historia de la ciencia'
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page()
        await pg.set_content('<div id=h></div>')
        out=[]
        for it in items:
            s = it['svg'].replace(' class="h-full w-full"','').replace(' role="img"','')
            s = re.sub(r'<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ', s, count=1) if 'xmlns=' not in s[:200] else s
            if 'viewBox' not in s[:300]:
                bb = await pg.evaluate('''s=>{const h=document.getElementById('h');h.innerHTML=s;const g=h.querySelector('svg');g.setAttribute('width','2000');g.setAttribute('height','2000');const b=g.getBBox();return [b.x,b.y,b.width,b.height]}''', s)
                x,y,w,hh = [round(v,1) for v in bb]
                pad=4
                s = s.replace('<svg ', f'<svg viewBox="{x-pad} {y-pad} {w+2*pad} {hh+2*pad}" ', 1)
            out.append({'id':it['id'],'nombre':name(it['id']),'grupo':group(it['id']),'svg':s})
        await b.close()
    order=['Célula','Niveles de organización','Uni y pluricelulares','Historia de la ciencia','Laboratorio']
    out.sort(key=lambda o:(order.index(o['grupo']),o['nombre']))
    json.dump(out, open(sys.argv[1],'w'), ensure_ascii=False, separators=(',',':'))
    print(len(out), [ (g, sum(o['grupo']==g for o in out)) for g in order])
asyncio.run(main())
