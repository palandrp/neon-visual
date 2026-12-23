"""Live world geometry, camera independence, lifecycle and CSP."""
from functools import partial
from http.server import ThreadingHTTPServer
import json
import os
from pathlib import Path
import sys
import threading
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from scripts.preview import PreviewHandler


def sheet_snapshot(page):
    grid = page.locator('#tiles.ex-sheet-active')
    expect(grid).to_be_visible()
    return grid.evaluate("""async grid => {
        await document.fonts.ready;
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const origin = grid.getBoundingClientRect();
        return Array.from(grid.children, tile => {
            const rect = tile.getBoundingClientRect();
            return {
                x: rect.left - origin.left, y: rect.top - origin.top,
                width: rect.width, height: rect.height,
                slack: Math.round(NEONTileLayout.contentSlack(tile)),
                overflow: tile.scrollWidth - tile.clientWidth
            };
        });
    }""")


def main():
    server = ThreadingHTTPServer(('127.0.0.1', 0), partial(PreviewHandler, directory=ROOT))
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH', '/usr/bin/chromium'), args=['--no-sandbox'])
            page = browser.new_page(viewport={'width': 1920, 'height': 1080})
            errors = []
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.add_init_script("window.violations=[];document.addEventListener('securitypolicyviolation',e=>violations.push(e.violatedDirective))")
            page.goto(f'http://127.0.0.1:{server.server_port}/playground.html')
            page.wait_for_selector('#tiles>.ex-tile')
            page.evaluate("window.originalTiles=Array.from(document.querySelector('#tiles').children)")
            page.locator('#joint-layout').check()
            desktop_sheet = sheet_snapshot(page)
            page.locator('#spatial-layout').check()
            page.wait_for_selector('.ex-spatial-viewport .ex-spatial-world', timeout=30000)
            page.evaluate("async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))}")
            def geometry():
                return page.evaluate("""()=>Array.from(document.querySelector('#tiles').children,t=>({
                    x:t.offsetLeft,y:t.offsetTop,w:t.offsetWidth,h:t.offsetHeight}))""")
            original = geometry()
            assert len(original) == len(page.evaluate('originalTiles'))
            assert page.locator('[data-ex-spatial-focal]').count() == 1
            for i, a in enumerate(original):
                assert a['x'] >= 0 and a['y'] >= 0 and a['w'] > 0 and a['h'] > 0
                for b in original[:i]:
                    assert (a['x']+a['w']<=b['x'] or b['x']+b['w']<=a['x'] or
                            a['y']+a['h']<=b['y'] or b['y']+b['h']<=a['y']), (a,b)
            world = page.locator('#tiles')
            transform = world.evaluate("e=>e.style.transform")
            page.get_by_role('button', name='Zoom in').click()
            assert world.evaluate("e=>e.style.transform") != transform
            assert geometry() == original
            page.get_by_role('button', name='Focus central tile').click()
            assert geometry() == original
            page.set_viewport_size({'width': 390, 'height': 844})
            page.wait_for_timeout(200)
            assert geometry() == original
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
            page.get_by_role('button', name='Fit all tiles').click()
            viewport = page.locator('.ex-spatial-viewport')
            viewport.focus()
            before = world.evaluate("e=>e.style.transform")
            page.keyboard.press('ArrowRight')
            assert world.evaluate("e=>e.style.transform") != before
            assert geometry() == original
            page.locator('#spatial-layout').uncheck()
            assert page.locator('.ex-spatial-shell').count() == 0
            assert page.evaluate("originalTiles.every((t,i)=>document.querySelector('#tiles').children[i]===t)")
            assert not world.evaluate("e=>e.style.transform")
            mobile_sheet = sheet_snapshot(page)
            assert len(mobile_sheet) == len(desktop_sheet)
            assert all(a['y'] + a['height'] <= b['y'] for a, b in zip(mobile_sheet, mobile_sheet[1:]))
            page.set_viewport_size({'width': 1920, 'height': 1080})
            assert sheet_snapshot(page) == desktop_sheet
            page.set_viewport_size({'width': 390, 'height': 844})
            assert sheet_snapshot(page) == mobile_sheet
            # Exercise mounting another explanation and restoring the printable grid.
            page.locator('#spatial-layout').check()
            expected = json.loads((ROOT / 'examples/sre.ru.json').read_text(encoding='utf-8'))
            page.locator('#fixture').select_option('sre.ru')
            # The previous canvas stays mounted while the new fixture loads.
            expect(page.locator('#title')).to_have_text(expected['title'], timeout=30000)
            headings = page.locator('.ex-spatial-viewport #tiles.ex-spatial-world > .ex-tile > header > h2')
            titles = [tile['title'] for tile in expected['tiles']]
            expect(headings).to_have_text(titles, timeout=30000)
            assert page.evaluate("originalTiles.every(tile => !tile.isConnected)")
            page.evaluate("window.dispatchEvent(new Event('beforeprint'))")
            assert page.locator('.ex-spatial-shell').count() == 0
            page.evaluate("window.dispatchEvent(new Event('afterprint'))")
            assert page.locator('.ex-spatial-shell').count() == 1
            expect(headings).to_have_text(titles)
            page.locator('#spatial-layout').uncheck()
            # Returning to the sheet reactivates its joint layout observer.
            page.locator('#joint-layout').uncheck()
            expect(page.locator('#tiles.ex-sheet-active')).to_have_count(0)
            page.evaluate("""()=>{
                const grid=document.querySelector('#tiles'), host=document.createElement('div');
                host.style.position='relative';
                host.style.height='540px';
                host.style.setProperty('--neon-canvas-top','82px');
                host.style.setProperty('--neon-canvas-bottom','36px');
                grid.before(host);
                host.append(grid);
                window.canvas=NEONSpatialCanvas.mount(grid,{fill:true});
            }""")
            for height in (540, 1360):
                frame = page.evaluate("""async height=>{
                    const grid=document.querySelector('#tiles'), shell=grid.closest('.ex-spatial-shell');
                    shell.parentNode.style.height=height+'px';
                    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
                    const viewport=grid.closest('.ex-spatial-viewport');
                    const v=viewport.getBoundingClientRect(), w=grid.getBoundingClientRect();
                    const tools=shell.querySelector('.ex-spatial-tools').getBoundingClientRect();
                    const box=grid.parentNode.getBoundingClientRect();
                    const anchor={clientX:box.left+39,clientY:box.top+53};
                    viewport.dispatchEvent(new WheelEvent('wheel',{...anchor,deltaY:-80,cancelable:true}));
                    const zoom=grid.getBoundingClientRect(), ratio=zoom.width/w.width;
                    canvas.overview();
                    return {height:v.height, top:w.top-v.top, gap:tools.top-w.bottom,
                        bottom:v.bottom-tools.bottom, zoom:ratio,
                        drift:Math.abs((anchor.clientY-w.top)*ratio-(anchor.clientY-zoom.top))};
                }""", height)
                assert abs(frame['height'] - height) <= 2, frame
                assert frame['top'] >= 82 and frame['gap'] >= 0 and frame['bottom'] >= 36, frame
                assert frame['zoom'] > 1 and frame['drift'] < 1, frame
            # Wheel events on a tile's descendants move the whole canvas in screen pixels.
            wheel = page.evaluate("""()=>{
                const heading=document.querySelector('#tiles > .ex-tile h2');
                const send=options=>heading.dispatchEvent(new WheelEvent('wheel',{
                    bubbles:true,cancelable:true,...options
                }));
                const start=canvas.getCamera(), scroll=window.scrollY;
                const down=send({deltaY:48}), moved=canvas.getCamera();
                const up=send({deltaY:-3,deltaMode:WheelEvent.DOM_DELTA_LINE});
                const restored=canvas.getCamera();
                const horizontal=send({deltaX:20});
                send({deltaY:-60,ctrlKey:true});
                const zoomed=canvas.getCamera();
                send({deltaY:60,altKey:true});
                const end=canvas.getCamera();
                return {handled:!down&&!up&&horizontal, pageStill:scroll===window.scrollY,
                    vertical:start.scale===moved.scale&&start.x===moved.x,
                    distance:(moved.y-start.y)*start.scale, drift:Math.abs(restored.y-start.y),
                    zoom:zoomed.scale>start.scale&&Math.abs(end.scale-start.scale)<1e-6};
            }""")
            assert wheel['handled'] and wheel['pageStill'] and wheel['vertical'], wheel
            assert abs(wheel['distance'] - 48) < 1e-6 and wheel['drift'] < 1e-6 and wheel['zoom'], wheel
            page.evaluate('canvas.focusViewport()')
            expect(viewport).to_be_focused()
            page.evaluate('canvas.stop()')
            assert not page.locator('.ex-spatial-shell').count()
            expect(world.locator(':scope > .ex-tile > header > h2')).to_have_text(titles)
            assert not errors and not page.evaluate('violations'), (errors, page.evaluate('violations'))
            browser.close()
    finally:
        server.shutdown()
        server.server_close()
        thread.join()
    print('Spatial canvas browser acceptance: PASS')


if __name__ == '__main__':
    main()
