#!/usr/bin/env python3
"""Gesture and cloud checks in WebKit, the engine inside Safari (WebKitGTK through its WebDriver).

  xvfb-run -a -s "-screen 0 1600x1000x24" python3 test/ui/webkit/gestures.py [--shots DIR]
  (setup once: apt-get install -y webkit2gtk-driver xvfb && pip install selenium)

Phone profile (iPhone user agent): the in-page checks of test/ui/lib/gesturechecks.js, with synthetic
touch pointer events. Laptop profile: a real WebDriver mouse drags the map, starting on a whole pixel.
Not iOS Safari itself: no Apple touch timing, rubber-banding or GPU.
"""
import argparse, functools, http.server, os, socketserver, sys, threading, time
from selenium import webdriver
from selenium.webdriver.common.action_chains import ActionChains
from selenium.webdriver.common.by import By
from selenium.webdriver.webkitgtk.options import Options

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..'))
CHECKS = os.path.join(ROOT, 'test', 'ui', 'lib', 'gesturechecks.js')
MINIBROWSER = '/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser'
IPHONE_UA = ('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 '
             '(KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1')
STATE = """const S=window.__mwm,{camera,controls}=S.view,T=controls.target,P=camera.position,[sx,sy]=arguments;
const v=new P.constructor(sx/innerWidth*2-1,-(sy/innerHeight*2-1),0.5).unproject(camera).sub(P).normalize(),t=(T.y-P.y)/v.y;
return [P.x+v.x*t,P.z+v.z*t,T.x,T.z];"""


def serve(port):
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    socketserver.TCPServer.allow_reuse_address = True
    srv = socketserver.ThreadingTCPServer(('127.0.0.1', port), functools.partial(Quiet, directory=ROOT))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def browser(size, phone, port):
    o = Options()
    o.binary_location = MINIBROWSER
    o.add_argument('--automation')
    if phone:
        o.add_argument(f'--user-agent={IPHONE_UA}')
    d = webdriver.WebKitGTK(options=o)
    d.set_window_size(*size)
    d.set_script_timeout(600)
    d.get(f'http://127.0.0.1:{port}/?demo=1')
    for _ in range(120):
        time.sleep(1)
        if d.execute_script("return document.body.classList.contains('ready') && !!window.__mwm"):
            break
    else:
        raise RuntimeError('the app did not become ready')
    time.sleep(3)
    d.execute_script("window.__errs=[];addEventListener('error',e=>__errs.push(e.message));addEventListener('unhandledrejection',e=>__errs.push(String(e.reason)));")
    return d


def shot(d, shots, name):
    if shots:
        d.execute_script("window.__mwm.view.render()")
        d.save_screenshot(os.path.join(shots, name + '.png'))


def phone(port, shots):
    d = browser((390, 844), True, port)
    try:
        shot(d, shots, 'safari-phone-start')
        d.execute_script(open(CHECKS).read())
        res = d.execute_async_script("const done=arguments[arguments.length-1];window.__gestureChecks().then(done,e=>done([['checks ran',false,String(e&&e.stack||e)]]));")
        # a real change of window size: WebKit can hand back an uncleared cloud buffer (a black sky)
        d.set_window_size(430, 900); time.sleep(3)
        c = d.execute_script("const {camera,controls}=window.__mwm.view;camera.position.set(0,6,40);controls.update();camera.updateMatrixWorld();return window.__sky();")
        res.append(['the sky is still drawn after the window changes size', sum(c[:3]) > 30, f'rgb {c[:3]}'])
        d.set_window_size(390, 844); time.sleep(2)
        d.execute_script("const {camera,controls}=window.__mwm.view;controls.target.set(-5,1.2,2);camera.position.set(-5,9,12);controls.update();")
        time.sleep(2)
        shot(d, shots, 'safari-phone-clouds')
        errs = d.execute_script("return __errs.join(' | ')")
        return [('Safari phone', n, ok, det) for n, ok, det in res] + [('Safari phone', 'no page errors', not errs, errs)]
    finally:
        d.quit()


def laptop(port, shots):
    d = browser((1280, 840), False, port)
    out = []
    try:
        shot(d, shots, 'safari-laptop-start')
        d.execute_script("const r=window.__mwm.view.renderer;window.__realRender=r.render;r.render=(s,c)=>c.updateMatrixWorld();document.getElementById('labels').style.display='none';const S=window.__mwm,{camera,controls}=S.view;S.rig.cancel();controls.target.set(0,0.5,0);camera.position.set(0,22,22);controls.update();camera.updateMatrixWorld();")
        time.sleep(0.5)  # a still map: the welcome flight may still be moving the camera
        gl = d.find_element(By.ID, 'gl')
        w, h = d.execute_script('return [innerWidth, innerHeight]')
        x0, y0 = 800, 420
        g0 = d.execute_script(STATE, x0, y0)
        a = ActionChains(d).move_to_element_with_offset(gl, x0 - w // 2, y0 - h // 2).click_and_hold()
        for _ in range(10):
            a = a.move_by_offset(-20, -6).pause(0.016)
        a.pause(0.15).release().perform()
        time.sleep(0.8)
        g1 = d.execute_script(STATE, x0 - 200, y0 - 60)
        gd = ((g1[0] - g0[0]) ** 2 + (g1[1] - g0[1]) ** 2) ** 0.5
        moved = ((g1[2] - g0[2]) ** 2 + (g1[3] - g0[3]) ** 2) ** 0.5
        out.append(('Safari laptop', 'a mouse drag keeps the ground under the cursor and rests where it was let go', gd < 0.05 and moved > 2, f'ground moved {gd:.3f} km, centre {moved:.1f} km'))
        d.execute_script("const v=window.__mwm.view;v.renderer.render=window.__realRender;document.getElementById('labels').style.display='';const {camera,controls}=v;controls.target.set(-5,1.2,2);camera.position.set(-5,9,12);controls.update();")
        time.sleep(2)
        shot(d, shots, 'safari-laptop-clouds')
        errs = d.execute_script("return __errs.join(' | ')")
        out.append(('Safari laptop', 'no page errors', not errs, errs))
    finally:
        d.quit()
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--shots', default='')
    ap.add_argument('--port', type=int, default=0, help='0: any free port, so runners can work side by side')
    ap.add_argument('--only', choices=['phone', 'laptop'])
    a = ap.parse_args()
    if a.shots:
        os.makedirs(a.shots, exist_ok=True)
    srv = serve(a.port)
    port = srv.server_address[1]
    failed = 0
    try:
        for name, fn in (('phone', phone), ('laptop', laptop)):
            if a.only and a.only != name:
                continue
            for prof, n, ok, det in fn(port, a.shots):
                print(f"{'PASS' if ok else 'FAIL'} [{prof}] {n}" + (f'  ({det})' if det else ''), flush=True)
                failed += not ok
    finally:
        srv.shutdown()
    print('ALL PASS' if not failed else f'{failed} FAILED')
    sys.exit(1 if failed else 0)


if __name__ == '__main__':
    main()
