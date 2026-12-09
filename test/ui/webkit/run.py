#!/usr/bin/env python3
"""The UI checks in WebKit, the engine inside Safari (WebKitGTK through its WebDriver), on a
phone-sized and a laptop-sized window, in this session. Runs the same in-page checks as the Chromium
runners (test/ui/lib/*checks.js), a layout audit at several sizes, and saves a screenshot of every state.

  npm run test:safari [-- --only phone|laptop] [-- --shots DIR]

Setup once per machine (Ubuntu): scripts/safari_test.sh does it (webkit2gtk-driver, xvfb, selenium).

What this is not: iOS Safari itself. WebKitGTK shares Safari's engine (layout, CSS, JS, WebGL) but
not iOS touch handling, rubber-banding, the dynamic toolbar or Apple's GPU. Taps on the phone profile
are synthetic pointer events (pointerType "touch") followed by a click, as a real tap; the laptop
profile uses a real WebDriver mouse.
"""
import argparse, functools, glob, http.server, os, socketserver, sys, threading, time
from selenium import webdriver
from selenium.webdriver.common.action_chains import ActionChains
from selenium.webdriver.common.by import By
from selenium.webdriver.webkitgtk.options import Options

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..'))
# every check file registers window.__<name>Checks; each is run in turn
CHECKS = sorted(glob.glob(os.path.join(ROOT, 'test', 'ui', 'lib', '*checks.js')))
MINIBROWSER = '/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser'
IPHONE_UA = ('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 '
             '(KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1')
PROFILES = [
    # name, window size, phone?, sizes for the layout sweep
    ('Safari phone', (390, 844), True, [(320, 640), (390, 844), (844, 390)]),
    ('Safari laptop', (1280, 840), False, [(1024, 700), (1280, 840), (1440, 900)]),
]

TOUCH_TAP = """
window.__tap = (x, y) => new Promise((done) => {
  const t = document.elementFromPoint(x, y) || document.body, id = 7 + Math.floor(Math.random() * 1000);
  const o = { pointerId: id, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, bubbles: true, cancelable: true, composed: true, button: 0, buttons: 1 };
  t.dispatchEvent(new PointerEvent('pointerdown', o));
  setTimeout(() => {
    t.dispatchEvent(new PointerEvent('pointerup', { ...o, buttons: 0 }));
    t.dispatchEvent(new MouseEvent('click', { clientX: x, clientY: y, bubbles: true, cancelable: true, composed: true }));
    setTimeout(done, 20);
  }, 70);
});"""

LAYOUT_AUDIT = """
const vis=(e)=>{for(let n=e;n&&n!==document.body;n=n.parentElement){const cs=getComputedStyle(n);if(cs.display==='none'||cs.visibility==='hidden'||+cs.opacity<0.05||n.hidden)return false;}return true;};
const leaves=[...document.querySelectorAll('#top *, #timeline *, #info *, #layers *, #trailCard *, #camCard *, #hint, #banner, #compass')].filter(e=>[...e.childNodes].some(c=>c.nodeType===3&&c.textContent.trim())&&vis(e));
// what a scrolling row (the ticket days and times) hides is clipped away, not off the screen
const clip=(e,r)=>{let l=r.left,t=r.top,rt=r.right,b=r.bottom;for(let n=e.parentElement;n&&n!==document.body;n=n.parentElement){const cs=getComputedStyle(n),p=n.getBoundingClientRect(),sc=(o)=>o==='auto'||o==='scroll';if(sc(cs.overflowX)&&n.scrollWidth>n.clientWidth+1){l=Math.max(l,p.left);rt=Math.min(rt,p.right);}if(sc(cs.overflowY)&&n.scrollHeight>n.clientHeight+1){t=Math.max(t,p.top);b=Math.min(b,p.bottom);}}return {left:l,top:t,right:rt,bottom:b,width:Math.max(0,rt-l),height:Math.max(0,b-t)};};
const boxes=leaves.map(e=>{const rg=document.createRange();rg.selectNodeContents(e);return {e,r:clip(e,rg.getBoundingClientRect()),t:e.textContent.trim().slice(0,24)};}).filter(b=>b.r.width>0&&b.r.height>0);
const bad=[];
for(let i=0;i<boxes.length;i++){const a=boxes[i];
  if(a.r.left<-1||a.r.right>innerWidth+1||a.r.bottom>innerHeight+1)bad.push('"'+a.t+'" leaves the screen');
  for(let j=i+1;j<boxes.length;j++){const b=boxes[j];if(a.e.contains(b.e)||b.e.contains(a.e))continue;
    const ox=Math.min(a.r.right,b.r.right)-Math.max(a.r.left,b.r.left),oy=Math.min(a.r.bottom,b.r.bottom)-Math.max(a.r.top,b.r.top);
    if(ox>2&&oy>2){const pa=a.e.closest('.glass,#top,#hint,#banner,#compass'),pb=b.e.closest('.glass,#top,#hint,#banner,#compass');if(pa===pb)bad.push('"'+a.t+'" overlaps "'+b.t+'"');}}}
return [...new Set(bad)];"""


def serve(port):
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    handler = functools.partial(Quiet, directory=ROOT)
    socketserver.TCPServer.allow_reuse_address = True
    srv = socketserver.ThreadingTCPServer(('127.0.0.1', port), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def run_checks(d, fn, phone):
    if phone:
        return d.execute_async_script(
            "const done = arguments[arguments.length - 1];"
            f"window.{fn}({{ tap: window.__tap, touch: true }}).then(done, (e) => done([['checks ran', false, String(e && e.stack || e)]]));")
    return run_with_mouse(d, fn)


def run_profile(name, size, phone, sizes, port, shots):
    o = Options()
    o.binary_location = MINIBROWSER
    o.add_argument('--automation')  # MiniBrowser only takes a WebDriver session in automation mode
    if phone:
        o.add_argument(f'--user-agent={IPHONE_UA}')
    d = webdriver.WebKitGTK(options=o)
    results = []
    shot = lambda label: shots and d.save_screenshot(os.path.join(shots, f"{name.replace(' ', '-').lower()}-{label}.png"))
    try:
        d.set_window_size(*size)
        d.set_script_timeout(600)
        t0 = time.time()
        d.get(f'http://127.0.0.1:{port}/?demo=1')
        for _ in range(120):  # the app is ready once the welcome screen has lifted
            time.sleep(1)
            if d.execute_script("return document.body.classList.contains('ready')"):
                break
        else:
            shot('1-start')
            return [(name, 'the welcome screen lifts', False, 'still there after 120 s')]
        results.append((name, 'the welcome screen lifts', True, f'{time.time() - t0:.0f} s'))
        time.sleep(2)
        shot('1-start')
        d.execute_script("window.__errs = []; addEventListener('error', (e) => __errs.push(e.message)); addEventListener('unhandledrejection', (e) => __errs.push(String(e.reason)));")
        if phone:
            d.execute_script(TOUCH_TAP)
        for f in CHECKS:
            d.execute_script(open(f).read())
            fn = d.execute_script("return Object.keys(window).filter((k) => /^__\\w+Checks$/.test(k) && !window.__ran?.includes(k))")
            for k in fn:
                d.execute_script("(window.__ran = window.__ran || []).push(arguments[0])", k)
                results += [(name, n, ok, det) for n, ok, det in run_checks(d, k, phone)]
        shot('2-after-walkthrough')
        for w, h in sizes:
            d.set_window_size(w, h)
            time.sleep(3)
            iw, ih = d.execute_script('return [innerWidth, innerHeight]')
            bad = d.execute_script(LAYOUT_AUDIT)
            results.append((name, f'layout at {iw}x{ih}: no text overlaps or leaves the screen', not bad, '; '.join(bad)))
            shot(f'3-{w}x{h}')
        d.set_window_size(*size); time.sleep(2)
        # hiking routes and altitude rings: the states a person would look at
        for label, js in [
            ('routes', "document.getElementById('lTrails').click(); window.__mwm.view.controls.target.set(-14,2,-1); window.__mwm.view.camera.position.set(-14,14,12); window.__mwm.view.controls.update();"),
            ('route card', "const L=window.__mwm.labels.find(l=>l.kind==='trail'&&l.ref.code==='PR 1'); L.el.click();"),
            ('tickets', "document.querySelector('#tix [data-act=book]').click();"),
            ('ticket step 2', "document.querySelector('#tix [data-act=next]').click();"),
            ('ticket step 3', "document.querySelector('#tix [data-act=next]').click();"),
            ('ticket step 4', "const t=document.getElementById('tix'),f=(k,v)=>{const i=t.querySelector('[data-f='+k+']');i.value=v;i.dispatchEvent(new Event('input',{bubbles:true}));};f('name','Ana Silva');f('email','ana@example.com');f('country','Portugal');t.querySelector('[data-f=agree]').click();t.querySelector('[data-act=next]').click();"),
            ('ticket', "document.querySelector('#tix [data-act=pay]').click();"),
            ('rings', "localStorage.removeItem('mwm-tickets'); localStorage.removeItem('mwm-hiker'); document.getElementById('lAlt').click();"),
        ]:
            d.execute_script(js); time.sleep(5)
            bad = d.execute_script(LAYOUT_AUDIT)
            results.append((name, f'layout with {label}: no text overlaps or leaves the screen', not bad, '; '.join(bad)))
            shot(f"5-{label.replace(' ', '-')}")
        d.execute_script("document.getElementById('trailCard').hidden || document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape'}))")
        for label, js in [('layers', "document.getElementById('layersBtn').click()"), ('info', "document.getElementById('layersBtn').click(); document.getElementById('infoBtn').click()"),
                          ('pipeline', "document.getElementById('infoBtn').click(); document.getElementById('pipeBtn').click()")]:
            d.execute_script(js); time.sleep(2)
            bad = d.execute_script(LAYOUT_AUDIT)
            results.append((name, f'layout with {label} open: no text overlaps or leaves the screen', not bad, '; '.join(bad)))
            shot(f'4-{label}')
        errs = d.execute_script("return (window.__errs || []).join(' | ')")
        results.append((name, 'no page errors', not errs, errs))
    finally:
        d.quit()
    return results


def run_with_mouse(d, fn):
    """Laptop profile: the checks ask for a tap; a real WebDriver mouse clicks there."""
    d.execute_script(
        "window.__res = null; window[arguments[0]]({ tap: (x, y) => new Promise((r) => { window.__click = [x, y]; window.__clickDone = r; }) })"
        ".then((r) => { window.__res = r; }, (e) => { window.__res = [['checks ran', false, String(e && e.stack || e)]]; });", fn)
    body = d.find_element(By.ID, 'gl')  # the full-screen map canvas
    t0 = time.time()
    while time.time() - t0 < 600:
        res = d.execute_script('return window.__res')
        if res:
            return res
        at = d.execute_script('const c = window.__click; window.__click = null; return c')
        if at:
            w, h = d.execute_script('return [innerWidth, innerHeight]')
            ActionChains(d).move_to_element_with_offset(body, int(at[0] - w / 2), int(at[1] - h / 2)).click().perform()
            d.execute_script('window.__clickDone && window.__clickDone()')
        time.sleep(0.05)
    return [('checks ran', False, 'timed out')]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--shots', default='')
    ap.add_argument('--port', type=int, default=8794)
    ap.add_argument('--only', choices=['phone', 'laptop'], help='run one device profile')
    a = ap.parse_args()
    if a.shots:
        os.makedirs(a.shots, exist_ok=True)
    srv = serve(a.port)
    failed = 0
    try:
        for name, size, phone, sizes in PROFILES:
            if a.only and a.only not in name:
                continue
            for prof, n, ok, det in run_profile(name, size, phone, sizes, a.port, a.shots):
                print(f"{'PASS' if ok else 'FAIL'} [{prof}] {n}" + (f'  ({det})' if det else ''), flush=True)
                failed += not ok
    finally:
        srv.shutdown()
    print('ALL PASS' if not failed else f'{failed} FAILED')
    sys.exit(1 if failed else 0)


if __name__ == '__main__':
    main()
