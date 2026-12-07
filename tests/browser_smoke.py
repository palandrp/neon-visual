"""Render actual standalone files in Chromium with a local fixture transport stub."""
import json
import os
from pathlib import Path
import re
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
NAMES = ('devops','devops.ru','sre','sre.ru','diagram_fixture','chart_fixture')
FIXTURES = {name: json.loads((ROOT/f'examples/{name}.json').read_text()) for name in NAMES}
# The harness uses set_content rather than a listening HTTP server, so it also
# runs in network-restricted test environments. The actual gallery retains CSP.
html = (ROOT/'playground.html').read_text()
html = re.sub(r'<meta http-equiv="Content-Security-Policy"[^>]*>', '', html)
html = re.sub(r'<link rel="stylesheet" href="([^"<>]+)">',
              lambda m: '<style>'+ (ROOT/m[1]).read_text() +'</style>', html)
html = re.sub(r'<script defer src="[^"<>]+"></script>', '', html)
js = 'const fixtureData='+json.dumps(FIXTURES,ensure_ascii=True).replace('<','\\u003c')+';\n'
js += '''window.fetch = async path => {
 const key = /^examples\\/([a-z_.]+)\\.json$/.exec(path)?.[1];
 return {ok:Object.hasOwn(fixtureData,key),json:async()=>fixtureData[key]};
};\n'''
for name in ('visual-assets.js','diagrams.js','charts.js','renderer.js','preview.js'):
    js += (ROOT/'static'/name).read_text()+'\n'
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
    page = browser.new_page(viewport={'width':1920,'height':1080})
    errors = []
    page.on('pageerror',lambda error: errors.append(str(error)))
    page.on('console',lambda message: errors.append(message.text) if message.type=='error' else None)
    page.set_content(html)
    page.add_script_tag(content=js)
    for name,doc in FIXTURES.items():
        page.select_option('#fixture',name)
        page.wait_for_function('(title)=>document.querySelector("#title").textContent===title && document.querySelector("#status").textContent.includes("bundled fixture")',arg=doc['title'])
        assert page.locator('.ex-tile').count()==len(doc['tiles']),name
        for width,height in ((1920,1080),(2048,1152),(2560,1440),(3840,2160),(390,844)):
            page.set_viewport_size({'width':width,'height':height})
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), (name,width)
    assert not errors, errors
    browser.close()
print('Standalone browser fixtures: PASS (fixture transport stub, CSP not exercised)')
