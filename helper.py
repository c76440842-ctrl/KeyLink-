"""KeyLink helper: lets the KeyLink page type into any app on this PC.
Install:  pip install websockets pynput
Run:      python helper.py https://YOURNAME.github.io
"""
import asyncio, json, secrets, sys, time
from pynput.keyboard import Controller, Key
from websockets.asyncio.server import serve

ALLOW_WIN = "--allow-win" in sys.argv  # Win/Cmd key is off unless you ask
if ALLOW_WIN:
    sys.argv.remove("--allow-win")
if len(sys.argv) != 2:
    sys.exit("Usage: python helper.py https://YOURNAME.github.io")
ORIGIN = sys.argv[1].rstrip("/")
TOKEN = secrets.token_urlsafe(16)
kb = Controller()
NAMES = {"Enter": "enter", "Backspace": "backspace", "Tab": "tab", "Escape": "esc",
         "Delete": "delete", "Home": "home", "End": "end", "PageUp": "page_up",
         "PageDown": "page_down", "ArrowUp": "up", "ArrowDown": "down",
         "ArrowLeft": "left", "ArrowRight": "right", "Meta": "cmd",
         "Control": "ctrl", "Alt": "alt", "Shift": "shift",
         **{f"F{i}": f"f{i}" for i in range(1, 13)}}

def press(key, mods):
    if not ALLOW_WIN and (key == "Meta" or "Meta" in mods):
        return
    if key in NAMES:
        target = getattr(Key, NAMES[key])
    elif len(key) == 1 and key.isprintable():
        target = key
        if mods == ["Shift"]:
            mods = []  # the character is already shifted
    else:
        return
    held = [getattr(Key, NAMES[m]) for m in mods if m in ("Control", "Alt", "Shift", "Meta")]
    try:
        for m in held:
            kb.press(m)
        kb.press(target)
        kb.release(target)
    finally:
        for m in reversed(held):
            kb.release(m)

busy = False

async def handle(ws):
    global busy
    owner = False
    try:
        first = json.loads(await asyncio.wait_for(ws.recv(), 10))
        if not secrets.compare_digest(str(first.get("token", "")).encode(), TOKEN.encode()):
            return
        if busy:
            return  # one connection at a time
        busy = owner = True
        await ws.send("ok")
        second, count = 0, 0
        async for raw in ws:
            now = int(time.monotonic())
            if now != second:
                second, count = now, 0
            count += 1
            if count > 30:  # faster than any human typist
                break
            m = json.loads(raw)
            press(str(m["key"]), list(m["mods"]))
    except Exception as e:
        print("Connection closed:", type(e).__name__)
    finally:
        if owner:
            busy = False

async def main():
    # 127.0.0.1 only: nothing else on the network can reach this
    async with serve(handle, "127.0.0.1", 8765, origins=[ORIGIN], max_size=1024):
        print("Helper running. Paste this token into the page:", TOKEN)
        await asyncio.Future()

asyncio.run(main())
