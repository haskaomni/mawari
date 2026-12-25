#!/usr/bin/env python3
# -*- coding: utf-8 -*-
import argparse, subprocess, time, json, base64, urllib.request, socket, struct, hashlib, os, pathlib

_ap = argparse.ArgumentParser(description="用无头 Chrome (CDP) 对生成的伪 3D 查看器做自动化交互测试并截图")
_ap.add_argument("html", nargs="?", default=str(pathlib.Path(__file__).resolve().parent.parent / "samples" / "anime" / "pseudo_3d_viewer.html"), help="要测试的查看器 HTML（默认 samples/anime/pseudo_3d_viewer.html）")
_ap.add_argument("--shots-dir", default=str(pathlib.Path.cwd() / "test_shots"), help="截图输出目录（默认 ./test_shots）")
_ap.add_argument("--port", type=int, default=9237, help="Chrome 远程调试端口")
_ap.add_argument("--chrome", default=os.environ.get("CHROME", "google-chrome"), help="Chrome/Chromium 可执行文件")
_args = _ap.parse_args()
_html = pathlib.Path(_args.html).resolve()
os.makedirs(_args.shots_dir, exist_ok=True)

# Minimal RFC6455 WebSocket client using Python stdlib only (zero external deps!)
class MiniWS:
    def __init__(self, url):
        # url like ws://127.0.0.1:9222/devtools/page/...
        rest = url[5:]
        host_port, path = rest.split("/", 1)
        path = "/" + path
        host, port = host_port.split(":")
        self.sock = socket.create_connection((host, int(port)), timeout=15)
        key = base64.b64encode(os.urandom(16)).decode()
        req = (
            f"GET {path} HTTP/1.1\r\n"
            f"Host: {host}:{port}\r\n"
            f"Upgrade: websocket\r\n"
            f"Connection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {key}\r\n"
            f"Sec-WebSocket-Version: 13\r\n\r\n"
        )
        self.sock.sendall(req.encode())
        buf = b""
        while b"\r\n\r\n" not in buf:
            buf += self.sock.recv(4096)
        self.extra = buf.split(b"\r\n\r\n", 1)[1]
        self.msg_id = 0

    def _recv_exact(self, n):
        while len(self.extra) < n:
            chunk = self.sock.recv(65536)
            if not chunk:
                raise EOFError("WS closed")
            self.extra += chunk
        out = self.extra[:n]
        self.extra = self.extra[n:]
        return out

    def send_text(self, text):
        data = text.encode("utf-8")
        mask = os.urandom(4)
        header = bytearray([0x81])
        length = len(data)
        if length < 126:
            header.append(0x80 | length)
        elif length < 65536:
            header.append(0x80 | 126)
            header.extend(struct.pack("!H", length))
        else:
            header.append(0x80 | 127)
            header.extend(struct.pack("!Q", length))
        header.extend(mask)
        masked = bytes(b ^ mask[i % 4] for i, b in enumerate(data))
        self.sock.sendall(bytes(header) + masked)

    def recv_msg(self):
        while True:
            b1, b2 = self._recv_exact(2)
            opcode = b1 & 0x0F
            length = b2 & 0x7F
            if length == 126:
                length = struct.unpack("!H", self._recv_exact(2))[0]
            elif length == 127:
                length = struct.unpack("!Q", self._recv_exact(8))[0]
            payload = self._recv_exact(length)
            if opcode == 1:
                return json.loads(payload.decode("utf-8"))
            elif opcode == 8:
                raise EOFError("WS close frame")

    def call(self, method, params=None):
        self.msg_id += 1
        cid = self.msg_id
        self.send_text(json.dumps({"id": cid, "method": method, "params": params or {}}))
        events = []
        while True:
            msg = self.recv_msg()
            if msg.get("id") == cid:
                if "error" in msg:
                    raise RuntimeError(f"CDP error {method}: {msg['error']}")
                return msg.get("result", {}), events
            events.append(msg)

    def close(self):
        try:
            self.sock.close()
        except Exception:
            pass

PORT = _args.port
chrome = subprocess.Popen(
    [
        _args.chrome, "--headless=new", "--no-sandbox", "--disable-gpu",
        f"--remote-debugging-port={PORT}",
        "--user-data-dir=/tmp/chrome-pseudo3d-test",
        "about:blank"
    ],
    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
)

try:
    ws_url = None
    for _ in range(40):
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json/list", timeout=1) as r:
                pages = json.loads(r.read().decode())
                for p in pages:
                    if p.get("type") == "page" and p.get("webSocketDebuggerUrl"):
                        ws_url = p["webSocketDebuggerUrl"]
                        break
            if ws_url:
                break
        except Exception:
            time.sleep(0.2)
    assert ws_url, "Chrome CDP failed to start"

    ws = MiniWS(ws_url)
    ws.call("Page.enable")
    ws.call("Runtime.enable")
    ws.call("Emulation.setDeviceMetricsOverride", {
        "width": 390, "height": 844, "deviceScaleFactor": 2, "mobile": True
    })

    url = _html.as_uri()
    _, evs = ws.call("Page.navigate", {"url": url})
    time.sleep(1.2)

    def eval_js(expr):
        res, _ = ws.call("Runtime.evaluate", {"expression": expr, "returnByValue": True})
        if "exceptionDetails" in res:
            raise RuntimeError(f"JS exception: {res['exceptionDetails']}")
        return res.get("result", {}).get("value")

    # Install error catcher & verify initial load
    init_state = eval_js("""(() => ({
        status: document.getElementById('statusBadge').textContent,
        angle: document.getElementById('angleValue').textContent,
        interp: document.getElementById('interpToggle').textContent,
        readout: document.getElementById('interpReadout').textContent,
        scrollHeight: document.documentElement.scrollHeight,
        innerHeight: window.innerHeight,
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth
    }))()""")
    print("Initial mobile state:", init_state)

    # Test 1: Click 90° button
    eval_js("Array.from(document.querySelectorAll('.preset-btn')).find(b=>b.dataset.deg==='90').click()")
    time.sleep(0.7)
    s90 = eval_js("({angle: document.getElementById('angleValue').textContent, dir: document.getElementById('angleDir').textContent, readout: document.getElementById('interpReadout').textContent})")
    print("After clicking 90 deg:", s90)

    # Test 2: Click 180° button
    eval_js("Array.from(document.querySelectorAll('.preset-btn')).find(b=>b.dataset.deg==='180').click()")
    time.sleep(0.7)
    s180 = eval_js("({angle: document.getElementById('angleValue').textContent, dir: document.getElementById('angleDir').textContent, readout: document.getElementById('interpReadout').textContent})")
    print("After clicking 180 deg:", s180)

    # Test 3: Toggle interpolation OFF then ON
    eval_js("document.getElementById('interpToggle').click()")
    time.sleep(0.15)
    s_off = eval_js("({btn: document.getElementById('interpToggle').textContent, readout: document.getElementById('interpReadout').textContent})")
    print("After toggling interp OFF:", s_off)
    eval_js("document.getElementById('interpToggle').click()")
    time.sleep(0.15)

    # Test 4: Simulate pointer drag on stageCard
    eval_js("""(() => {
        const el = document.getElementById('stageCard');
        const r = el.getBoundingClientRect();
        const y = r.top + r.height / 2;
        el.dispatchEvent(new PointerEvent('pointerdown', {clientX: r.left + 260, clientY: y, pointerId: 1, bubbles: true}));
        el.dispatchEvent(new PointerEvent('pointermove', {clientX: r.left + 120, clientY: y, pointerId: 1, bubbles: true}));
        el.dispatchEvent(new PointerEvent('pointerup', {clientX: r.left + 120, clientY: y, pointerId: 1, bubbles: true}));
    })()""")
    time.sleep(0.5)
    s_drag = eval_js("({angle: document.getElementById('angleValue').textContent, dir: document.getElementById('angleDir').textContent, readout: document.getElementById('interpReadout').textContent})")
    print("After pointer drag:", s_drag)

    # Set a nice 3/4 showcase angle (e.g. 330° or 35°? Let's show 315° or 0°/35° — let's use 30° front-left 3/4 view for mobile screenshot!)
    eval_js("""(() => {
        const sl = document.getElementById('angleSlider');
        sl.value = '32.5';
        sl.dispatchEvent(new Event('input', {bubbles: true}));
    })()""")
    time.sleep(0.2)

    shot_mob, _ = ws.call("Page.captureScreenshot", {"format": "png"})
    with open(os.path.join(_args.shots_dir, "preview_mobile.png"), "wb") as f:
        f.write(base64.b64decode(shot_mob["data"]))
    print("Saved preview_mobile.png")

    # Switch to Desktop 1280x800
    ws.call("Emulation.setDeviceMetricsOverride", {
        "width": 1280, "height": 800, "deviceScaleFactor": 2, "mobile": False
    })
    time.sleep(0.3)
    eval_js("""(() => {
        window.dispatchEvent(new Event('resize'));
        const sl = document.getElementById('angleSlider');
        sl.value = '22.4';
        sl.dispatchEvent(new Event('input', {bubbles: true}));
    })()""")
    time.sleep(0.25)

    desk_state = eval_js("""(() => ({
        scrollHeight: document.documentElement.scrollHeight,
        innerHeight: window.innerHeight,
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        angle: document.getElementById('angleValue').textContent,
        readout: document.getElementById('interpReadout').textContent
    }))()""")
    print("Desktop state:", desk_state)

    shot_desk, _ = ws.call("Page.captureScreenshot", {"format": "png"})
    with open(os.path.join(_args.shots_dir, "preview_desktop.png"), "wb") as f:
        f.write(base64.b64decode(shot_desk["data"]))
    print("Saved preview_desktop.png")

    ws.close()
finally:
    chrome.terminate()
    try:
        chrome.wait(timeout=3)
    except Exception:
        chrome.kill()
