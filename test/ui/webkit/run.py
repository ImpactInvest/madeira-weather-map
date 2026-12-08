#!/usr/bin/env python3
"""The UI checks in WebKit, the engine inside Safari (WebKitGTK through its WebDriver), on a
phone-sized and a laptop-sized window. Same in-page checks as the Chromium runner
(test/ui/lib/trailchecks.js), plus a layout audit and a screenshot of every state for a person to look at.

  xvfb-run -a -s "-screen 0 1600x1000x24" python3 test/ui/webkit/run.py [--shots DIR]

Setup once per machine (Ubuntu): see .claude/skills/ui-testing/SKILL.md
  apt-get install -y webkit2gtk-driver xvfb && pip install selenium

What this is not: iOS Safari itself. WebKitGTK shares Safari's engine (layout, CSS, JS, WebGL) but
not iOS touch handling, rubber-banding, the dynamic toolbar or Apple's GPU. Taps on the phone profile
are synthetic pointer events (pointerType "touch"); the laptop profile uses a real WebDriver mouse.
"""
import argparse, functools, http.server, os, socketserver, sys, threading, time
from selenium import webdriver
from selenium.webdriver.common.action_chains import ActionChains
from selenium.webdriver.common.by import By
from selenium.webdriver.webkitgtk.options import Options

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..'))  # test/ui/webkit -> repository
CHECKS = os.path.join(ROOT, 'test', 'ui', 'lib', 'trailchecks.js')
MINIBROWSER = '/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser'
IPHONE_UA = ('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 '
             '(KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1')
PROFILES = [
    # name, window size, phone?
    ('Safari phone', (390, 844), True),
    ('Safari laptop', (1280, 840), False),
]

# synthetic finger for the phone profile: the app listens to pointer events
TOUCH_TAP = """
window.__tap = (x, y) => new Promise((done) => {
  const t = document.elementFromPoint(x, y) || document.body, id = 7 + Math.floor(Math.random() * 1000);
  const o = { pointerId: id, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, bubbles: true, cancelable: true, composed: true, button: 0, buttons: 1 };
  t.dispatchEvent(new PointerEvent('pointerdown', o));
  setTimeout(() => { t.dispatchEvent(new PointerEvent('pointerup', { ...o, buttons: 0 })); setTimeout(done, 20); }, 70);
});"""

LAYOUT_AUDIT = """
const vis=(e)=>{for(let n=e;n&&n!==document.body;n=n.parentElement){const cs=getComputedStyle(n);if(cs.display==='none'||cs.visibility==='hidden'||+cs.opacity<0.05||n.hidden)return false;}return true;};
const leaves=[...document.querySelectorAll('#top *, #timeline *, #layers *, #trailCard *, #camCard *, #compass')].filter(e=>[...e.childNodes].some(c=>c.nodeType===3&&c.textContent.trim())&&vis(e));
const boxes=leaves.map(e=>{const rg=document.createRange();rg.selectNodeContents(e);return {e,r:rg.getBoundingClientRect(),t:e.textContent.trim().slice(0,24)};}).filter(b=>b.r.width>0);
const bad=[];
for(let i=0;i<boxes.length;i++){const a=boxes[i];
  if(a.r.left<-1||a.r.right>innerWidth+1||a.r.bottom>innerHeight+1)bad.push('"'+a.t+'" leaves the screen');
  for(let j=i+1;j<boxes.length;j++){const b=boxes[j];if(a.e.contains(b.e)||b.e.contains(a.e))continue;
    const ox=Math.min(a.r.right,b.r.right)-Math.max(a.r.left,b.r.left),oy=Math.min(a.r.bottom,b.r.bottom)-Math.max(a.r.top,b.r.top);
    if(ox>2&&oy>2){const pa=a.e.closest('.glass,#top,#compass'),pb=b.e.closest('.glass,#top,#compass');if(pa===pb)bad.push('"'+a.t+'" overlaps "'+b.t+'"');}}}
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


def run_profile(name, size, phone, port, shots):
    o = Options()
    o.binary_location = MINIBROWSER
    o.add_argument('--automation')  # MiniBrowser only takes a WebDriver session in automation mode
    if phone:
        o.add_argument(f'--user-agent={IPHONE_UA}')
    d = webdriver.WebKitGTK(options=o)
    results = []
    try:
        d.set_window_size(*size)
        d.set_script_timeout(600)
        d.get(f'http://127.0.0.1:{port}/?demo=1')
        for _ in range(90):  # the app is ready once the welcome veil has lifted
            time.sleep(1)
            if d.execute_script("return document.body.classList.contains('ready') && !!(window.__mwm && window.__mwm.trails)"):
                break
            if os.environ.get('DEBUG') and _ % 10 == 0:
                print(d.execute_script("return [document.body.className, document.title, document.readyState, location.href, document.body.innerHTML.slice(0, 200)]"), flush=True)
        else:
            return [(name, 'app became ready', False, 'timed out')]
        time.sleep(2)
        d.execute_script(open(CHECKS).read())
        d.execute_script("window.__errs = []; addEventListener('error', (e) => __errs.push(e.message)); addEventListener('unhandledrejection', (e) => __errs.push(String(e.reason)));")
        if phone:
            d.execute_script(TOUCH_TAP)
            res = d.execute_async_script(
                "const done = arguments[arguments.length - 1];"
                "window.__trailChecks({ tap: window.__tap, touch: true }).then(done, (e) => done([['checks ran', false, String(e && e.stack || e)]]));")
        else:
            res = run_with_mouse(d)
        results += [(name, n, ok, det) for n, ok, det in res]
        # look at the states a person would, and audit their layout
        states = [
            ('routes', "document.getElementById('lTrails').click(); window.__mwm.view.controls.target.set(-14,2,-1); window.__mwm.view.camera.position.set(-14,14,12); window.__mwm.view.controls.update();"),
            ('route card', "const L=window.__mwm.labels.find(l=>l.kind==='trail'&&l.ref.code==='PR 1'); L.el.click();"),
            ('rings', "document.getElementById('lAlt').click();"),
            ('layers open', "document.getElementById('layersBtn').click();"),
        ]
        for label, js in states:
            d.execute_script(js)
            time.sleep(5)
            bad = d.execute_script(LAYOUT_AUDIT)
            results.append((name, f'layout with {label}: no text overlaps or leaves the screen', not bad, '; '.join(bad)))
            if shots:
                d.save_screenshot(os.path.join(shots, f"{name.replace(' ', '-').lower()}-{label.replace(' ', '-')}.png"))
        errs = d.execute_script("return (window.__errs || []).join(' | ')")
        results.append((name, 'no page errors', not errs, errs))
    finally:
        d.quit()
    return results


def run_with_mouse(d):
    """Laptop profile: the checks ask for a tap; a real WebDriver mouse clicks there."""
    d.execute_script(
        "window.__res = null; window.__trailChecks({ tap: (x, y) => new Promise((r) => { window.__click = [x, y]; window.__clickDone = r; }) })"
        ".then((r) => { window.__res = r; }, (e) => { window.__res = [['checks ran', false, String(e && e.stack || e)]]; });")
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
    ap.add_argument('--port', type=int, default=8793)
    ap.add_argument('--only', choices=['phone', 'laptop'], help='run one device profile')
    a = ap.parse_args()
    if a.shots:
        os.makedirs(a.shots, exist_ok=True)
    srv = serve(a.port)
    failed = 0
    try:
        for name, size, phone in PROFILES:
            if a.only and a.only not in name:
                continue
            for prof, n, ok, det in run_profile(name, size, phone, a.port, a.shots):
                print(f"{'PASS' if ok else 'FAIL'} [{prof}] {n}" + (f'  ({det})' if det else ''), flush=True)
                failed += not ok
    finally:
        srv.shutdown()
    sys.exit(1 if failed else 0)


if __name__ == '__main__':
    main()
