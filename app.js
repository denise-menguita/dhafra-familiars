/* Dhafra Familiars
   - Camera: getUserMedia (needs HTTPS or localhost)
   - Boxing an animal in the frame: COCO-SSD (TensorFlow.js)
   - Naming the species: your own model in /model (Teachable Machine export),
     or MobileNet with the "imagenet" labels from animals.json as a fallback
   - Distance: estimated from the animal's apparent size (not a hardware sensor) */

const TIP = "Avoid using flash when photographing animals at night as this can temporarily blind them. Use non-invasive ambient lighting whenever possible.";
const COCO_ANIMALS = ["bird", "cat", "dog", "horse", "sheep", "cow", "elephant", "bear", "zebra", "giraffe"];
const CFG = {
  fov: 60,            // assumed camera field of view (degrees) along the frame's long side
  defSize: 1.0,       // animal size in metres when the species is not known yet
  defSafe: 20,        // safe distance in metres when the species is not known yet
  clearRatio: 1.1,    // must be this far beyond the safe distance to clear the warning
  clearChecks: 2,     // consecutive checks needed before the warning clears
  lostMs: 3000,       // clear the warning if no animal has been seen for this long
  tickMs: 600,        // time between detection checks
  minConf: 0.7,       // custom model confidence needed to accept a species
  upload: true,       // show the "Upload photo" button on the camera screen
  demo: new URLSearchParams(location.search).has("demo") // ?demo=1 turns the distance warning off for desk testing
};

let A = [];
let S = { f: [], u: "", p: {} };
let stream = null, det = null, mob = null, tm = null, tmLabels = [], modelsP = null;
let timer = null, flash = false, busy = false, rs = false;
let tooClose = false, farCount = 0, lastSeen = 0, box = null, guessed = null;

try { const j = localStorage.getItem("df3"); if (j) S = Object.assign(S, JSON.parse(j)); } catch (e) {}
const sv = () => { try { localStorage.setItem("df3", JSON.stringify(S)); } catch (e) {} };
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const byId = id => A.find(a => a.id === id);
const ic = a => a.map(x => "<div><span>" + x[0] + "</span>" + x[1] + "</div>").join("");
const orb = (a, cls) => '<div class="orb ' + (cls || "") + '">' + (S.p[a.id] ? '<img alt="' + esc(a.n) + '" src="' + S.p[a.id] + '">' : a.e) + "</div>";

/* Familiars list, grouped by rarity. Change TIER_ORDER to reorder the sections. */
const TIER_ORDER = ["Uncommon", "Rare", "Legendary", "Common"];
function dexHTML() {
  const cell = a => {
    const f = S.f.includes(a.id);
    return '<button class="cell' + (f ? "" : " lock") + '" onclick="' + (f ? "bio('" + a.id + "',false)" : "hint('" + a.id + "')") + '">' + orb(a) + (f ? esc(a.n) : "???") + "</button>";
  };
  const secs = TIER_ORDER.map(t => {
    const l = A.filter(a => a.r === t); if (!l.length) return "";
    const n = l.filter(a => S.f.includes(a.id)).length;
    return '<h3 class="sec t-' + t + '">' + t + " <span>" + n + "/" + l.length + '</span></h3><div class="grid">' + l.map(cell).join("") + "</div>";
  }).join("");
  return '<div class="c"><h2>Familiars <span class="mut">' + S.f.length + "/" + A.length + '</span></h2><p class="mut">Tap an undiscovered animal for a hint on how to find it.</p>' + secs + '<button class="lnk" id="rs" onclick="reset()">Reset progress</button></div>';
}

/* ---------- Accounts (saved on this device only) ---------- */
const ACC = "df3acc";
const accts = () => { try { return JSON.parse(localStorage.getItem(ACC)) || {}; } catch (e) { return {}; } };
const toHex = b => Array.from(b).map(x => x.toString(16).padStart(2, "0")).join("");
const fromHex = s => Uint8Array.from(s.match(/../g).map(x => parseInt(x, 16)));
async function hashPw(pw, salt) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"]);
  return toHex(new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 100000, hash: "SHA-256" }, k, 256)));
}
function authErr(m) { const e = $("#err"); if (e) e.textContent = m; }
async function signUp() {
  const u = $("#un").value.trim(), p = $("#pw").value, p2 = $("#pw2").value, key = u.toLowerCase();
  if (u.length < 3) return authErr("Username must be at least 3 characters.");
  if (p.length < 10 || !/[a-z]/.test(p) || !/[A-Z]/.test(p) || !/[0-9]/.test(p) || !/[^A-Za-z0-9]/.test(p))
  return authErr("Password needs at least 10 characters, with an uppercase letter, a lowercase letter, a number, and a symbol.");
  if (p !== p2) return authErr("Passwords don’t match.");
  const all = accts();
  if (all[key]) return authErr("That username is taken. Try another or log in.");
  try {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    all[key] = { u, salt: toHex(salt), h: await hashPw(p, salt) };
    localStorage.setItem(ACC, JSON.stringify(all));
  } catch (e) { return authErr("Couldn’t save your login on this device."); }
  S.u = u; sv(); show("explore");
}
async function logIn() {
  const u = $("#un").value.trim(), p = $("#pw").value, a = accts()[u.toLowerCase()];
  try {
    if (!a || await hashPw(p, fromHex(a.salt)) !== a.h) return authErr("Username or password is incorrect.");
  } catch (e) { return authErr("Couldn’t log in on this device."); }
  S.u = a.u; sv(); show("explore");
}

/* ---------- Screens ---------- */
function show(n) {
  stopCam(); flash = false;
  const m = {
    welcome: '<div class="c ctr"><div class="orb big">🦌</div><h1>Dhafra Familiars</h1><p class="mut">Find the wildlife of Al Dhafra and learn how to treat it right.</p><button class="btn" onclick="show(\'signup\')">Start</button></div>',
    signup: '<div class="c ctr"><h2>Sign up</h2><input type="text" id="un" placeholder="Username" aria-label="Username" autocomplete="username"><input type="password" id="pw" placeholder="Password" aria-label="Password" autocomplete="new-password"><input type="password" id="pw2" placeholder="Re-enter password" aria-label="Re-enter password" autocomplete="new-password"><p class="mut" style="font-size:13px;max-width:300px">At least 10 characters, with an uppercase letter, a lowercase letter, a number and a symbol.</p><p class="err" id="err" role="alert"></p><button class="btn" onclick="signUp()">Sign up</button><button class="lnk" onclick="show(\'login\')">I already have an account</button><button class="lnk" onclick="show(\'guest\')">Continue as guest</button></div>',
    login: '<div class="c ctr"><h2>Log in</h2><input type="text" id="un" placeholder="Username" aria-label="Username" autocomplete="username"><input type="password" id="pw" placeholder="Password" aria-label="Password" autocomplete="current-password"><p class="err" id="err" role="alert"></p><button class="btn" onclick="logIn()">Log in</button><button class="lnk" onclick="show(\'signup\')">Sign up</button></div>',
    guest: '<div class="c ctr"><p>Are you sure you want to play as a guest?<br>You can still sign up later.</p><button class="btn" onclick="show(\'explore\')">Continue</button><button class="lnk" onclick="show(\'signup\')">Sign up</button></div>',
    explore: '<div class="view"><video id="vid" autoplay playsinline muted></video><div class="msg" id="cm">Starting camera…</div><div class="rule">No flash · Keep your distance</div><div id="warn" class="warn" role="alert" aria-live="assertive"></div><div id="busy">Identifying…</div>' + (CFG.upload ? '<button class="up" onclick="$(\'#fu\').click()">📁 Upload photo</button>' : "") + '</div>' +
      '<div class="ctl"><button id="fb" class="rb" onclick="toggleFlash()" aria-label="Flash">⚡</button><button id="sh" class="shut" onclick="snap()" aria-label="Take photo"></button><button class="rb" onclick="modal(\'<p>\'+TIP+\'</p>\',\'Got it\')" aria-label="Photo tips">i</button></div>' +
      '<input id="fi" type="file" accept="image/*" capture="environment" hidden onchange="pickFile(this)"><input id="fu" type="file" accept="image/*" hidden onchange="pickFile(this)">',
    dex: dexHTML()
  };
  $("#scr").innerHTML = m[n]; $("#scr").scrollTop = 0;
  $("#nav").hidden = !(n === "explore" || n === "dex");
  $("#n1").className = n === "explore" ? "on" : ""; $("#n2").className = n === "dex" ? "on" : "";
  if (n === "explore") startCam();
}

function bio(id, nw) {
  const a = byId(id); stopCam(); $("#nav").hidden = true;
  $("#scr").innerHTML = '<div class="c">' + (nw ? '<div class="ribbon">New discovery</div>' : "") + orb(a, "big") +
    '<h2 style="text-align:center">' + esc(a.n) + '</h2><div style="text-align:center"><span class="tier t-' + a.r + '">' + a.r + '</span></div><div class="row"><div><h3>Habitat</h3><div class="ic">' + ic(a.h) + '</div></div><div><h3>Diet</h3><div class="ic">' + ic(a.d) + "</div></div></div>" +
    "<p>" + esc(a.t) + "</p><p><b>Where in Al Dhafra:</b> " + esc(a.w) + '</p><div class="note"><b>How to treat it:</b> ' + esc(a.g) + '</div><button class="btn" style="align-self:center" onclick="show(\'' + (nw ? "explore" : "dex") + '\')">' + (nw ? "Keep exploring" : "Back to Familiars") + "</button></div>";
  $("#scr").scrollTop = 0;
}
function hint(id) { const a = byId(id); modal('<div class="orb" style="filter:grayscale(1) brightness(0);opacity:.35">' + a.e + "</div><h2>???</h2><p>" + esc(a.i) + "</p>", "Got it"); }
function modal(h, b) {
  const m = document.createElement("div"); m.className = "md"; m.onclick = () => m.remove();
  m.innerHTML = '<div class="mc" onclick="event.stopPropagation()">' + h + '<button class="btn" style="min-width:140px;padding:12px 28px">' + b + "</button></div>";
  m.querySelector("button").onclick = () => m.remove(); $("#app").appendChild(m); m.querySelector("button").focus();
}
function reset() { const r = $("#rs"); if (!rs) { rs = true; r.textContent = "Tap again to reset"; return; } S.f = []; S.p = {}; sv(); rs = false; show("dex"); }

/* ---------- Models ---------- */
function loadModels() {
  if (modelsP) return modelsP;
  modelsP = (async () => {
    det = await cocoSsd.load({ base: "lite_mobilenet_v2" });
    try { // your own trained species model (see model/README.md)
      tm = await tf.loadLayersModel("model/model.json");
      tmLabels = (await (await fetch("model/metadata.json")).json()).labels;
    } catch (e) { tm = null; }
    if (!tm) mob = await mobilenet.load({ version: 2, alpha: 1.0 });
  })();
  modelsP.catch(() => { modelsP = null; });
  return modelsP;
}

// Returns {id, p} for the best matching Familiar in the image, or null.
async function recognise(src) {
  if (tm) {
    const out = tf.tidy(() => tm.predict(tf.browser.fromPixels(src).resizeBilinear([224, 224]).toFloat().div(127.5).sub(1).expandDims(0)));
    const d = Array.from(await out.data()); out.dispose();
    const i = d.indexOf(Math.max(...d));
    const lab = String(tmLabels[i] || "").toLowerCase();
    const a = A.find(x => x.id.toLowerCase() === lab || x.n.toLowerCase() === lab);
    return a && d[i] >= CFG.minConf ? { id: a.id, p: d[i] } : null;
  }
  if (mob) {
    const res = await mob.classify(src, 5);
    for (const c of res) {
      const a = A.find(x => (x.imagenet || []).some(k => c.className.toLowerCase().includes(k)));
      if (a && c.probability >= 0.25) return { id: a.id, p: c.probability };
    }
  }
  return null;
}

/* ---------- Camera ---------- */
function startCam() {
  const cm = $("#cm");
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { cm.textContent = "Camera not available. Tap the shutter to take or choose a photo."; return; }
  navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false }).then(s => {
    if (!$("#vid")) { s.getTracks().forEach(t => t.stop()); return; }
    stream = s; $("#vid").srcObject = s; cm.textContent = "Loading animal models…";
    return loadModels().then(() => { if (!$("#vid")) return; cm.style.display = "none"; tick(); })
      .catch(() => { cm.textContent = "Couldn’t load the animal models. Check your connection and reload."; });
  }).catch(() => { cm.textContent = "Camera access is blocked. Tap the shutter to take or choose a photo instead."; });
}
function stopCam() {
  clearTimeout(timer); timer = null;
  if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
  tooClose = false; farCount = 0; box = null; guessed = null;
}
function torch(on) { if (!stream) return; const t = stream.getVideoTracks()[0]; try { t.applyConstraints({ advanced: [{ torch: on }] }).catch(() => {}); } catch (e) {} }
function toggleFlash() {
  flash = !flash; $("#fb").className = "rb" + (flash ? " on" : ""); torch(flash);
  if (flash) modal("<p>" + TIP + "</p>", "Got it");
}

/* ---------- Distance sensing and the too-close warning ---------- */
function crop(v, b, m) {
  const w = v.videoWidth || v.width, h = v.videoHeight || v.height;
  let x = 0, y = 0, cw = w, ch = h;
  if (b) {
    const px = b[2] * m, py = b[3] * m;
    x = Math.max(0, b[0] - px); y = Math.max(0, b[1] - py);
    cw = Math.min(w - x, b[2] + 2 * px); ch = Math.min(h - y, b[3] + 2 * py);
  }
  const c = document.createElement("canvas"); c.width = Math.round(cw); c.height = Math.round(ch);
  c.getContext("2d").drawImage(v, x, y, cw, ch, 0, 0, c.width, c.height);
  return c;
}
function thumb(c) {
  const t = document.createElement("canvas"), z = Math.min(c.width, c.height); t.width = t.height = 160;
  t.getContext("2d").drawImage(c, (c.width - z) / 2, (c.height - z) / 2, z, z, 0, 0, 160, 160);
  return t.toDataURL("image/jpeg", 0.6);
}
async function tick() {
  if (!stream || !det) return;
  const v = $("#vid");
  try {
    if (v && v.videoWidth) {
      const r = await det.detect(v);
      const a = r.filter(o => COCO_ANIMALS.includes(o.class) && o.score > 0.5).sort((p, q) => q.bbox[2] * q.bbox[3] - p.bbox[2] * p.bbox[3])[0];
      box = a ? a.bbox : null;
      await check(v);
    }
  } catch (e) {}
  if (stream) timer = setTimeout(tick, CFG.tickMs);
}
async function check(v) {
  const now = Date.now();
  if (!box) { if (tooClose && now - lastSeen > CFG.lostMs) setWarn(false); return; }
  lastSeen = now;
  let g = null;
  try { g = await recognise(crop(v, box, 0.15)); } catch (e) {}
  guessed = g ? byId(g.id) : null;
  const size = guessed ? guessed.size : CFG.defSize, safe = guessed ? guessed.safe : CFG.defSafe;
  // pinhole camera estimate: distance = real size x focal length (pixels) / size in pixels
  const f = Math.max(v.videoWidth, v.videoHeight) / (2 * Math.tan(CFG.fov * Math.PI / 360));
  const est = size * f / Math.max(box[2], box[3]);
  if (CFG.demo) return;
  if (!tooClose) { if (est < safe) setWarn(true, safe, est); }
  else if (est >= safe * CFG.clearRatio) { if (++farCount >= CFG.clearChecks) setWarn(false); }
  else { farCount = 0; setWarn(true, safe, est); }
}
function setWarn(on, safe, est) {
  const w = $("#warn"); if (!w) return;
  if (on) {
    if (!tooClose && navigator.vibrate) navigator.vibrate(200);
    tooClose = true; farCount = 0;
    w.innerHTML = "<div><b>You’re too close</b><span>About " + (est < 1 ? "under 1" : Math.round(est)) + " m away. Move back to at least " + safe + " m to protect the animal.</span></div>";
    w.classList.add("on");
  } else { tooClose = false; farCount = 0; w.classList.remove("on"); w.innerHTML = ""; }
  const s = $("#sh"); if (s) s.classList.toggle("off", on);
}

/* ---------- Taking a photo ---------- */
function snap() {
  if (busy || tooClose) return;
  if (flash) { modal("<p>Flash is on. " + TIP + "</p><p>Turn flash off to take the photo.</p>", "Got it"); return; }
  const v = $("#vid");
  if (stream && v && v.videoWidth) shoot(crop(v, box, 0.15)); else $("#fi").click();
}
function pickFile(inp) {
  const f = inp.files && inp.files[0]; inp.value = ""; if (!f) return;
  const im = new Image();
  im.onload = () => {
    const s = Math.min(1, 800 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement("canvas");
    c.width = Math.round(im.naturalWidth * s); c.height = Math.round(im.naturalHeight * s);
    c.getContext("2d").drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(im.src); shoot(c, true);
  };
  im.src = URL.createObjectURL(f);
}
async function shoot(c, upload) {
  busy = true; const bz = $("#busy"); if (bz) bz.style.display = "grid";
  try {
    await loadModels();
    let r = null;
    if (upload && det) { // uploaded photos: find the animal first, then crop to it for a better match
      const o = (await det.detect(c)).filter(x => COCO_ANIMALS.includes(x.class) && x.score > 0.4).sort((p, q) => q.bbox[2] * q.bbox[3] - p.bbox[2] * p.bbox[3])[0];
      if (o) r = await recognise(crop(c, o.bbox, 0.15));
    }
    if (!r) r = await recognise(c);
    if (r) {
      const nw = !S.f.includes(r.id);
      if (nw) { S.f.push(r.id); S.p[r.id] = thumb(c); sv(); }
      busy = false; bio(r.id, nw); return;
    }
    modal("<h2>Not a Familiar yet</h2><p>I couldn’t match this to an animal in the game. Try a closer, clearer photo.</p>", "Try again");
  } catch (e) {
    modal("<p>Something went wrong while identifying. Check your connection and try again.</p>", "Got it");
  }
  busy = false; const b2 = $("#busy"); if (b2) b2.style.display = "none";
}

/* ---------- Start ---------- */
fetch("animals.json").then(r => r.json()).then(d => { A = d; show("welcome"); })
  .catch(() => { $("#scr").innerHTML = '<div class="c ctr"><p>Couldn’t load animals.json. Serve this folder over HTTP (or GitHub Pages) instead of opening the file directly.</p></div>'; });
