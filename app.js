"use strict";
if (window.top !== window.self) { document.body.textContent = "KeyLink cannot run inside another page."; throw new Error("framed"); }
const $ = id => document.getElementById(id);
const PREFIX = "keylink-v1-";
const ABC = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 32 chars, no look-alikes
const SPECIAL = ["Enter","Backspace","Tab","Escape","Delete","Home","End","PageUp","PageDown",
  "ArrowUp","ArrowDown","ArrowLeft","ArrowRight","Meta",
  "F1","F2","F3","F4","F5","F6","F7","F8","F9","F10","F11","F12"];
const MODS = ["Control","Alt","Shift","Meta"];

let peer, conn, pending, helper, role, idle, ignored = 0;
function resetIdle() {
  clearTimeout(idle);
  idle = setTimeout(() => { newPeer(); say("Idle for 10 minutes. Disconnected."); }, 600000);
}

const say = t => $("status").textContent = t;
// Built from both devices' encryption keys, so anyone in the middle changes it
async function safetyNumber(c) {
  const pc = c.peerConnection;
  const prints = [pc.localDescription, pc.remoteDescription]
    .map(d => (d.sdp.match(/a=fingerprint:.*/g) || []).join().trim().toUpperCase());
  if (!prints[0] || !prints[1]) throw new Error("no fingerprint");
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(prints.sort().join("|")));
  const n = String(new DataView(hash).getUint32(0) % 100000000).padStart(8, "0");
  return n.slice(0,4) + " " + n.slice(4);
}

// No STUN/TURN servers: devices can only reach each other on the same local network
const LAN = { config: { iceServers: [] } };
async function onSameWifi(c) {
  const stats = await c.peerConnection.getStats();
  const by = {}; stats.forEach(r => by[r.id] = r);
  for (const r of Object.values(by)) {
    if (r.type === "candidate-pair" && (r.nominated || r.selected) && r.state === "succeeded") {
      return by[r.localCandidateId]?.candidateType === "host" && by[r.remoteCandidateId]?.candidateType === "host";
    }
  }
  return false;
}

const randomCode = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => ABC[b % 32]).join("");

function validMouse(m) {
  const n = (v, lim) => Number.isInteger(v) && Math.abs(v) <= lim;
  if (!m || m.t !== "mouse") return false;
  if (m.a === "move") return n(m.dx, 300) && n(m.dy, 300);
  if (m.a === "scroll") return n(m.dy, 20);
  if (m.a === "click") return ["left","right","middle"].includes(m.b) && (m.n === 1 || m.n === 2);
  if (m.a === "down" || m.a === "up") return ["left","right","middle"].includes(m.b);
  return false;
}

function validKey(m) {
  return m && m.t === "key" && typeof m.key === "string" &&
    ([...m.key].length === 1 || SPECIAL.includes(m.key)) &&
    Array.isArray(m.mods) && m.mods.length <= 4 && m.mods.every(x => MODS.includes(x));
}

/* ---------- PC side ---------- */
function startHost() {
  role = "host";
  $("pick").hidden = true; $("host").hidden = false;
  newPeer();
}

function newPeer() {
  endSession();
  if (peer) peer.destroy();
  ignored = 0; pending = null; $("request").hidden = true;
  const code = randomCode(8);
  $("code").textContent = "...";
  peer = new Peer(PREFIX + code, LAN);
  peer.on("open", () => {
    $("code").textContent = code.slice(0,4) + "-" + code.slice(4);
    say("Waiting for a keyboard.");
  });
  peer.on("connection", onRequest);
  peer.on("error", e => say("Connection error: " + e.type));
}

function onRequest(c) {
  // only ONE device: anyone else is turned away while busy
  if (conn || pending) { c.on("open", () => { c.send({t:"busy"}); setTimeout(() => c.close(), 500); }); return; }
  pending = c;
  const timer = setTimeout(() => { if (pending === c) deny(); }, 30000);
  c.on("data", async m => {
    if (pending === c && m && m.t === "hello") {
      $("reqName").textContent = String(m.name).slice(0,30);
      if (!(await onSameWifi(c))) { c.send({t:"notlan"}); setTimeout(() => c.close(), 500); pending = null; return; }
      const num = await safetyNumber(c);
      if (pending !== c) return;
      $("reqNum").textContent = num;
      $("request").hidden = false;
    } else if (conn === c && validMouse(m)) {
      resetIdle();
      if (helper && helper.readyState === 1) helper.send(JSON.stringify(m));
    } else if (conn === c && validKey(m)) {
      resetIdle(); typeKey(m);
    } // anything before Accept is thrown away
  });
  c.on("close", () => {
    clearTimeout(timer);
    if (pending === c) { pending = null; $("request").hidden = true; }
    if (conn === c) { newPeer(); say("Keyboard disconnected. New code made."); }
  });
}

function accept() {
  if (!pending) return;
  conn = pending; pending = null;
  resetIdle();
  $("request").hidden = true; $("disconnect").hidden = false;
  conn.send({t:"accepted"});
  $("code").textContent = "IN USE";
  say("Connected. Press Disconnect any time.");
}

function deny() {
  const c = pending; pending = null;
  $("request").hidden = true;
  if (!c) return;
  c.send({t:"denied"});
  setTimeout(() => c.close(), 500);
  if (++ignored >= 3) { newPeer(); say("Too many requests. Made a new code."); }
}

function typeKey(m) {
  if (helper && helper.readyState === 1) { helper.send(JSON.stringify(m)); return; }
  if (m.mods.some(x => x !== "Shift")) return; // shortcuts need the helper
  const p = $("pad"), a = p.selectionStart, b = p.selectionEnd;
  if ([...m.key].length === 1) p.setRangeText(m.key, a, b, "end");
  else if (m.key === "Enter") p.setRangeText("\n", a, b, "end");
  else if (m.key === "Tab") p.setRangeText("\t", a, b, "end");
  else if (m.key === "Backspace") p.setRangeText("", a === b ? Math.max(0, a-1) : a, b, "end");
  else if (m.key === "Delete") p.setRangeText("", a, a === b ? b+1 : b, "end");
  else if (m.key === "ArrowLeft") p.selectionStart = p.selectionEnd = Math.max(0, a-1);
  else if (m.key === "ArrowRight") p.selectionStart = p.selectionEnd = b+1;
}

function connectHelper() {
  if (helper) helper.close();
  const token = $("token").value.trim();
  helper = new WebSocket("ws://127.0.0.1:8765");
  helper.onopen = () => helper.send(JSON.stringify({t:"auth", token}));
  helper.onmessage = e => { if (e.data === "ok") say("Helper on. Keys now type into the active app."); };
  helper.onclose = () => say("Helper not connected. Check it is running and the token is right.");
}

/* ---------- Keyboard side ---------- */
function startJoin() {
  role = "kb";
  $("pick").hidden = true; $("join").hidden = false;
  say("Enter the code shown on the PC.");
}

function connect() {
  const code = $("joinCode").value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (code.length !== 8) return say("The code has 8 characters.");
  endSession();
  if (peer) peer.destroy();
  say("Connecting...");
  peer = new Peer(undefined, LAN);
  peer.on("error", e => say(e.type === "peer-unavailable" ? "No PC with that code." : "Error: " + e.type));
  peer.on("open", () => {
    const c = peer.connect(PREFIX + code, {reliable:true, serialization:"json"});
    c.on("open", async () => {
      const name = /Android|iPhone|iPad/.test(navigator.userAgent) ? "A phone or tablet" : "A computer";
      $("num").textContent = await safetyNumber(c);
      $("numBox").hidden = false;
      c.send({t:"hello", name});
      say("Request sent. Press Accept on the PC if the numbers match.");
    });
    c.on("data", m => {
      if (m.t === "accepted") {
        conn = c;
        $("join").hidden = true; $("keyboard").hidden = false; $("disconnect").hidden = false;
        say("Connected. You are now the keyboard.");
      } else if (m.t === "denied") say("The PC ignored the request.");
      else if (m.t === "notlan") say("Not on the same Wi-Fi as the PC. Join the same network and try again.");
      else if (m.t === "busy") say("That PC already has a device connected.");
    });
    c.on("close", () => { if (conn === c) endSession("Disconnected."); });
  });
}

function endSession(msg) {
  if (conn && conn.open) try { conn.send({t:"mouse", a:"up", b:"left"}); } catch (e) {}
  showPane(false); $("mDrag").classList.remove("on");
  held.clear(); paintMods(); $("numBox").hidden = true;
  clearTimeout(idle);
  const c = conn; conn = null;
  if (c) c.close();
  $("disconnect").hidden = true; $("keyboard").hidden = true;
  if (role === "kb") $("join").hidden = false;
  if (msg) say(msg);
}

const held = new Set(); // sticky on-screen modifiers
function send(key, mods) {
  if (conn && conn.open) conn.send({t:"key", key, mods});
}

const LAYOUT = [
  ["Escape","F1","F2","F3","F4","F5","F6","F7","F8","F9","F10","F11","F12"],
  ["`~","1!","2@","3#","4$","5%","6^","7&","8*","9(","0)","-_","=+","Backspace"],
  ["Tab","q","w","e","r","t","y","u","i","o","p","[{","]}","\\|"],
  ["a","s","d","f","g","h","j","k","l",";:","'\"","Enter"],
  ["Shift","z","x","c","v","b","n","m",",<",".>","/?","Delete"],
  ["Control","Meta","Alt","Space","ArrowLeft","ArrowUp","ArrowDown","ArrowRight"]
];
const LABEL = {Escape:"Esc",Backspace:"⌫",Delete:"Del",Control:"Ctrl",Meta:"Win",Space:"␣",
  ArrowLeft:"←",ArrowUp:"↑",ArrowDown:"↓",ArrowRight:"→"};

function paintMods() {
  document.querySelectorAll("[data-mod]").forEach(b => b.classList.toggle("on", held.has(b.dataset.mod)));
}

const WIDTH = {Backspace:1.8,Tab:1.4,Enter:1.8,Shift:2,Delete:1.3,Control:1.4,Meta:1.2,Alt:1.2,Space:4};

LAYOUT.forEach(row => {
  const div = document.createElement("div"); div.className = "row";
  if (row[0] === "Escape") { div.className = "row fn"; div.hidden = true; }
  row.forEach(k => {
    const b = document.createElement("button");
    b.textContent = LABEL[k] || (k.length === 2 && !/^F\d$/.test(k) ? k[0] : k);
    if (MODS.includes(k)) b.dataset.mod = k;
    b.style.flexGrow = WIDTH[k] || 1;
    b.onclick = () => {
      if (MODS.includes(k)) {
        // tap Win twice to press it on its own
        if (held.has(k)) { held.delete(k); if (k === "Meta") send("Meta", []); }
        else held.add(k);
      } else {
        const shift = held.has("Shift");
        let key = k;
        if (k === "Space") key = " ";
        else if (k.length === 2 && !/^F\d$/.test(k)) key = k[shift ? 1 : 0];
        else if (k.length === 1 && shift) key = k.toUpperCase();
        send(key, [...held]);
        held.clear();
      }
      paintMods();
      b.blur();
    };
    div.appendChild(b);
  });
  $("keys").appendChild(div);
});

document.addEventListener("keydown", e => {
  if (role !== "kb" || !conn) return;
  const key = e.key;
  if ([...key].length !== 1 && !SPECIAL.includes(key)) return;
  e.preventDefault();
  const mods = [];
  if (e.ctrlKey) mods.push("Control");
  if (e.altKey) mods.push("Alt");
  if (e.shiftKey) mods.push("Shift");
  if (e.metaKey && key !== "Meta") mods.push("Meta");
  send(key, mods);
});

function sendM(o) { if (conn && conn.open) conn.send(Object.assign({t:"mouse"}, o)); }
const showPane = m => { $("kbPane").hidden = m; $("mousePane").hidden = !m; $("tabKb").classList.toggle("on", !m); $("tabMouse").classList.toggle("on", m); };
$("tabKb").onclick = () => showPane(false);
$("tabMouse").onclick = () => showPane(true);
(function () {
  const pad = $("touchpad"); let last, moved, t0, ax = 0, ay = 0, dragging = false, queued = false, qx = 0, qy = 0;
  const flush = () => { queued = false; const x = Math.round(qx), y = Math.round(qy); qx -= x; qy -= y; if (x || y) sendM({a:"move", dx:x, dy:y}); };
  pad.onpointerdown = e => { pad.setPointerCapture(e.pointerId); last = [e.clientX, e.clientY]; moved = 0; t0 = Date.now(); };
  pad.onpointermove = e => {
    if (!last) return;
    const k = +$("speed").value, dx = e.clientX - last[0], dy = e.clientY - last[1];
    last = [e.clientX, e.clientY]; moved += Math.abs(dx) + Math.abs(dy);
    const f = k * (1 + Math.min(Math.hypot(dx, dy) / 25, 2));
    qx += Math.max(-300, Math.min(300, dx * f)); qy += Math.max(-300, Math.min(300, dy * f));
    if (!queued) { queued = true; requestAnimationFrame(flush); }
  };
  pad.onpointerup = () => { last = null; if (moved < 8 && Date.now() - t0 < 300) sendM({a:"click", b:"left", n:1}); };
  pad.ondblclick = e => e.preventDefault();
  const strip = $("scrollStrip"); let sy = null, acc = 0;
  strip.onpointerdown = e => { strip.setPointerCapture(e.pointerId); sy = e.clientY; acc = 0; };
  strip.onpointermove = e => { if (sy === null) return; acc += (sy - e.clientY) / 12; sy = e.clientY; const v = Math.trunc(acc); if (v) { acc -= v; sendM({a:"scroll", dy:Math.max(-20, Math.min(20, v))}); } };
  strip.onpointerup = () => { sy = null; };
  $("mL").onclick = () => sendM({a:"click", b:"left", n:1});
  $("mM").onclick = () => sendM({a:"click", b:"middle", n:1});
  $("mR").onclick = () => sendM({a:"click", b:"right", n:1});
  $("mDrag").onclick = () => { dragging = !dragging; sendM({a:dragging ? "down" : "up", b:"left"}); $("mDrag").classList.toggle("on", dragging); };
  pad.addEventListener("dblclick", () => sendM({a:"click", b:"left", n:2}));
})();
$("fnBtn").onclick = () => { const r = document.querySelector(".row.fn"); r.hidden = !r.hidden; };
$("beHost").onclick = startHost;
$("beKb").onclick = startJoin;
$("newCode").onclick = newPeer;
$("accept").onclick = accept;
$("ignore").onclick = deny;
$("connect").onclick = connect;
$("disconnect").onclick = () => {
  if (role === "host") { newPeer(); say("Disconnected. New code made."); }
  else endSession("Disconnected.");
};
$("copy").onclick = () => navigator.clipboard.writeText($("pad").value).then(() => say("Copied."));
$("helperBtn").onclick = connectHelper;
