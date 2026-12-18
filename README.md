# KeyLink

Use one device as a keyboard for another, over encrypted WebRTC (no Bluetooth).

## Turn the site on
Settings > Pages > Deploy from a branch > `main` / root > Save.

## Connect
1. On the PC, open the site and pick **This is the PC**.
2. On the other device, pick **This is the keyboard** and enter the code.
3. On the PC, check the number matches, then **Accept**.

## Type into any app (optional)
    pip install websockets pynput
    python helper.py https://c76440842-ctrl.github.io

Mouse mode (touchpad, clicks, scroll) also needs the helper.

Paste the printed token into the PC page. The Win/Cmd key is blocked unless you add `--allow-win`.

## Safety
Only accept your own devices: a connected keyboard can control your PC while the helper runs.
Devices are introduced by the public PeerJS server, which you have to trust. No software is hack-proof.

`peerjs.min.js` is PeerJS 1.5.4 (see `peerjs.LICENSE`).
