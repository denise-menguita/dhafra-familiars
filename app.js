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

const FACTS = {
  oryx: ["Known in Arabic as Al Maha.", "Both males and females have horns."],
  gazelle: ["Its pale coat reflects sunlight and helps it stay cool.", "It gets much of its water from the plants it eats."],
  sandcat: ["Thick fur on its paws protects them from hot sand.", "Its large, low-set ears can hear prey moving under the sand."],
  ruppell: ["Furry soles protect its feet from hot sand.", "Look for the white tip on its tail."],
  fox: ["A male is called a dog fox and a female a vixen.", "Its large ears help it lose heat."],
  porcupine: ["It cannot shoot its quills.", "It rattles its quills to warn off predators."],
  dhab: ["It stores fat in its thick tail.", "It is darker when cool and turns paler as it warms up."],
  monitor: ["It smells with its forked tongue.", "Its slit-shaped nostrils help keep sand out."],
  houbara: ["Males show off by raising their neck feathers and running.", "The female raises the chicks on her own."],
  sooty: ["It breeds in late summer and feeds its chicks on migrating birds.", "Many spend the winter in Madagascar."],
  flamingo: ["Its pink colour comes from pigments in its food.", "It feeds with its head upside down."],
  osprey: ["It can turn an outer toe backwards to grip slippery fish.", "It can close its nostrils when it dives."],
  cormorant: ["It lives only around the Arabian Peninsula and Gulf region.", "It swims underwater to chase fish."],
  owl: ["It is also called the Pharaoh eagle-owl.", "Females are larger than males."],
  peregrine: ["Its name means 'wanderer'.", "Females are bigger than males, which are called tiercels.", "A third eyelid protects its eyes during a dive."],
  dugong: ["It is more closely related to elephants than to dolphins.", "Adult males, and some older females, have small tusks."],
  humpback: ["It has a hump under its back fin.", "It usually stays in small groups close to shore."],
  bottlenose: ["Each dolphin has its own signature whistle, like a name.", "It sleeps with half of its brain awake."],
  hawksbill: ["Its narrow beak pulls sponges out of reef cracks.", "Warmer sand produces more female hatchlings."],
  greenturtle: ["It is named for its greenish fat, not its shell.", "Adult males have longer tails than females."]
};
const LEGACY_ANIMAL_IDS = {
  "oryx": "arabian_oryx",
  "gazelle": "arabian_sand_gazelle",
  "sandcat": "sand_cat",
  "ruppell": "ruppells_fox",
  "fox": "arabian_red_fox",
  "porcupine": "indian_crested_porcupine",
  "dhab": "egyptian_spiny_tailed_lizard",
  "monitor": "desert_monitor",
  "houbara": "asian_houbara_bustard",
  "sooty": "sooty_falcon",
  "flamingo": "greater_flamingo",
  "osprey": "osprey",
  "cormorant": "socotra_cormorant",
  "owl": "desert_eagle_owl",
  "peregrine": "peregrine_falcon",
  "dugong": "dugong",
  "humpback": "indian_ocean_humpback_dolphin",
  "bottlenose": "indo_pacific_bottlenose_dolphin",
  "hawksbill": "hawksbill_turtle",
  "greenturtle": "green_turtle"
};
function normalizeAnimalId(id) { return LEGACY_ANIMAL_IDS[id] || id; }

let A = [];
let S = { f: [], u: "", p: {} };
let stream = null, det = null, mob = null, tm = null, tmLabels = [], modelsP = null;
let timer = null, flash = false, busy = false, rs = false;
let tooClose = false, farCount = 0, lastSeen = 0, box = null, guessed = null;

let account = null;
const cloud = window.DHAFRA_CLOUD;
function localRead(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) || fallback; }
  catch (e) { return fallback; }
}
function localWrite(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
}
const guestKey = "df3guest";
const photoKey = id => "df3photos:" + id;
function loadGuest() {
  guestNotes();
  // Never reuse another signed-in player's old device-wide progress.
  const legacy = localRead("df3", {});
  const guest = localRead(guestKey, legacy.u ? {} : legacy);
  account = null;
  S = {
    f: Array.isArray(guest.f) ? [...new Set(guest.f.map(normalizeAnimalId).filter(id => byId(id)))] : [],
    u: "",
    p: Object.fromEntries(Object.entries(guest.p || {}).map(([id, photo]) => [normalizeAnimalId(id), photo]))
  };
}
function saveLocal() {
  if (account) localWrite(photoKey(account.id), S.p);
  else localWrite(guestKey, { f: S.f, p: S.p });
}
async function loadAccount(user) {
  const { data, error } = await cloud.from("discoveries").select("animal_id").eq("user_id", user.id);
  if (error) throw error;
  const found = [...new Set(data.map(row => normalizeAnimalId(row.animal_id)).filter(id => byId(id)))];
  account = user;
  await cloudNotes(user);
  const photos = localRead(photoKey(user.id), {});
  S = { f: found, u: user.email || "", p: Object.fromEntries(Object.entries(photos).filter(([id]) => found.includes(normalizeAnimalId(id))).map(([id, photo]) => [normalizeAnimalId(id), photo])) };
}
async function addDiscovery(id, photo, owner) {
  if ((account?.id || null) !== owner) throw new Error("Account changed. Try again.");
  if (owner) {
    const { error } = await cloud.from("discoveries").upsert(
      { user_id: owner, animal_id: id }, { onConflict: "user_id,animal_id", ignoreDuplicates: true }
    );
    if (error) throw error;
  }
  if ((account?.id || null) !== owner) throw new Error("Account changed. Try again.");
  if (!S.f.includes(id)) S.f.push(id);
  S.p[id] = photo;
  saveLocal();
}
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const byId = id => A.find(a => a.id === id);
const ic = a => a.map(x => "<div><span>" + x[0] + "</span>" + x[1] + "</div>").join("");
const orb = (a, cls) => '<div class="orb ' + (cls || "") + '">' + (typeof S.p[a.id] === "string" && S.p[a.id].startsWith("data:image/jpeg;base64,") ? '<img alt="' + esc(a.n) + '" src="' + esc(S.p[a.id]) + '">' : portraitArt(a)) + "</div>";

/* Field catalogue. Filters affect visibility only, never saved discoveries. */
const TIER_ORDER = ["Common", "Uncommon", "Rare", "Legendary"];
const dexFilter = { habitat: "all", status: "all" };
const SPECIES_CARD_ICONS = {
  arabian_oryx:"paw",arabian_sand_gazelle:"paw",sand_cat:"paw",ruppells_fox:"paw",
  arabian_red_fox:"paw",indian_crested_porcupine:"paw",
  egyptian_spiny_tailed_lizard:"reptile",desert_monitor:"reptile",
  asian_houbara_bustard:"bird",sooty_falcon:"bird",greater_flamingo:"bird",osprey:"bird",
  socotra_cormorant:"bird",desert_eagle_owl:"bird",peregrine_falcon:"bird",
  dugong:"sea",indian_ocean_humpback_dolphin:"sea",indo_pacific_bottlenose_dolphin:"sea",
  hawksbill_turtle:"shell",green_turtle:"shell"
};
function speciesCardIcon(id) { const a = byId(id); return a ? '<span class="animal-mark">' + a.e + '</span>' : atlasIcon("paw"); }
function filterSelect(id,label,values,selected) {
  return '<label class="dex-filter"><span>' + esc(label) + '</span><select id="' + id + '" onchange="setDexFilters()">' +
    values.map(([value,text]) => '<option value="' + value + '"' + (selected===value?' selected':'') + '>' + esc(text) + '</option>').join('') + '</select></label>';
}
function setDexFilters() {
  const habitat = $("#filter-habitat"), status = $("#filter-status");
  if (habitat && status) { dexFilter.habitat = habitat.value; dexFilter.status = status.value; }
  applyDexFilters();
}
function applyDexFilters() {
  let shown=0;
  document.querySelectorAll(".rarity-group").forEach(group => {
    let count=0;
    group.querySelectorAll(".atlas-cell").forEach(card => {
      const matchHabitat = dexFilter.habitat==="all" || card.dataset.habitats.split(",").includes(dexFilter.habitat);
      const matchStatus = dexFilter.status==="all" || card.dataset.status===dexFilter.status;
      card.hidden=!(matchHabitat && matchStatus);
      if (!card.hidden) { count++; shown++; }
    });
    group.hidden=count===0;
  });
  const empty=$("#dex-empty"), result=$("#dex-results");
  if(empty) empty.hidden=shown>0;
  if(result) result.textContent=(dexFilter.habitat==="all" && dexFilter.status==="all") ? A.length+" species" : shown+" matching species";
}
// Use the same habitat scene for locked cards, clues and photo-free profiles.
// Fixed atlas order: sorting the catalogue must never change an animal's artwork.
const plateIds = [
  "arabian_oryx",
  "arabian_sand_gazelle",
  "sand_cat",
  "ruppells_fox",
  "arabian_red_fox",
  "indian_crested_porcupine",
  "egyptian_spiny_tailed_lizard",
  "desert_monitor",
  "asian_houbara_bustard",
  "sooty_falcon",
  "greater_flamingo",
  "osprey",
  "socotra_cormorant",
  "desert_eagle_owl",
  "peregrine_falcon",
  "dugong",
  "indian_ocean_humpback_dolphin",
  "indo_pacific_bottlenose_dolphin",
  "hawksbill_turtle",
  "green_turtle"
];
function portraitArt(a) {
  const i=plateIds.indexOf(a.id);
  if(i<0) return speciesCardIcon(a.id);
  return `<span class="wild-print" aria-hidden="true" style="background-position:${(i%4)*100/3}% ${Math.floor(i/4)*25}%"></span>`;
}
function switchPlate(button) {
  const photo=$("#personal-photo"), art=$("#guide-art");
  photo.hidden=!photo.hidden;
  art.hidden=!photo.hidden;
  button.textContent=photo.hidden?"Show my photo":"Show illustration";
}
function habitatScene(a, photo=false) {
  if(photo && plateIds.includes(a.id)) return portraitArt(a);
  const habitat=a.h[0][1].toLowerCase();
  const dusk=["arabian_sand_gazelle","ruppells_fox","desert_eagle_owl","desert_monitor","peregrine_falcon","osprey","green_turtle","dugong"].includes(a.id);
  const src=photo && S.p[a.id];
  const image=typeof src==="string" && src.startsWith("data:image/jpeg;base64,");
  return `<div class="wild-scene landscape-${habitat}${dusk&&!image?" dusk":""}" aria-hidden="true">
    ${image?`<img src="${esc(src)}" alt="">`:`<i></i><i></i><i></i>${speciesCardIcon(a.id)}`}
  </div>`;
}
let lastPlate=null;
function openPlate(id) {
  lastPlate={id,scroll:$("#scr").scrollTop};
  bio(id,false);
}
function returnToCollection() {
  show("dex");
  if(lastPlate) {
    $("#scr").scrollTop=lastPlate.scroll;
    $("#plate-"+lastPlate.id)?.focus({preventScroll:true});
    lastPlate=null;
  }
}
function dexHTML() {
  const cell = a => {
    const found = S.f.includes(a.id);
    const n = String(A.indexOf(a)+1).padStart(2,"0");
    const habitats = a.h.map(x => x[1].toLowerCase()).join(",");
    const action=found?`openPlate('${a.id}')`:`hint('${a.id}')`;
    const label=found?esc(a.n):`Undiscovered species ${n}, ${esc(a.h[0][1])}, view clue`;
    return `<button class="atlas-cell ${found?'discovered':'undiscovered'}" data-habitats="${esc(habitats)}"
      id="${found?'plate-'+a.id:'clue-'+n}" data-status="${found?'discovered':'unseen'}" aria-label="${label}" onclick="${action}">
      ${habitatScene(a,found)}
      <span class="plate-no">#${n}</span>
      <span class="plate-caption">${found?esc(a.n):'???'}${atlasIcon(found?'book':'lock',true)}</span>
    </button>`;
  };
  const secs = TIER_ORDER.map(t=>{
    const l=A.filter(a=>a.r===t); if(!l.length) return "";
    const n=l.filter(a=>S.f.includes(a.id)).length;
    return '<section class="rarity-group t-'+t+'"><header class="atlas-tier-head"><h3>'+esc(t)+'</h3><span>'+n+' / '+l.length+' found</span></header><div class="atlas-grid">'+l.map(cell).join("")+'</div></section>';
  }).join("");
  const count=S.f.length;
  return '<div class="c collection atlas-collection"><header class="atlas-catalogue-head"><div><h1>Familiars</h1><p>Discover the wildlife of Al Dhafra</p></div><div class="atlas-collection-count"><strong>'+count+'</strong><span>/ '+A.length+'</span></div>' +
    '<progress value="'+count+'" max="'+Math.max(1,A.length)+'" aria-label="Animals discovered"></progress></header>' +
    '<div class="atlas-filters">'+filterSelect("filter-habitat","Habitat",[["all","All habitats"],["desert","Desert"],["coast","Coast"],["sea","Sea"]],dexFilter.habitat)+
    filterSelect("filter-status","Collection",[["all","All species"],["discovered","Discovered"],["unseen","Undiscovered"]],dexFilter.status)+'</div>' +
    '<div class="atlas-result-line"><span id="dex-results" aria-live="polite">'+A.length+' species</span><span>Tap to view a clue or profile</span></div>'+
    secs+'<div id="dex-empty" class="atlas-dex-empty" hidden><strong>No matching species</strong><p>Try a different habitat or collection filter.</p></div>' +
    '<footer class="collection-footer">' +
    (account ? '<p class="mut cloudnote">Signed in as <strong>'+esc(account.email || "player")+'</strong><br>Discoveries saved online</p>' :
    '<p class="mut cloudnote">Guest progress is saved on this device.</p><button class="lnk" onclick="show(\'signup\')">Create an account</button><button class="lnk" onclick="show(\'login\')">Log in</button>') +
    '<button class="lnk reset-link" id="rs" onclick="reset()">Reset progress</button></footer></div>';
}

/* ---------- Accounts (Supabase Auth) ---------- */
function authErr(m, kind="error") {
  const e = $("#err"); if (!e) return;
  e.dataset.kind = kind;
  e.setAttribute("role", kind === "error" ? "alert" : "status");
  e.textContent = m;
}
let authBusy = false;
function authWait(on) {
  authBusy = on;
  document.querySelectorAll("#scr button, #scr input").forEach(control => control.disabled = on);
  if (!on) {
    const consent = $("#privacy-consent");
    const submit = $("#signup-submit");
    if (consent && submit) submit.disabled = !consent.checked;
  }
}
function updateConsent(input) {
  const target = input.id === "guest-privacy-consent" ? $("#guest-continue") : $("#signup-submit");
  if (target) target.disabled = !input.checked;
}
function privacyConsentHTML(id, copy) {
  return '<div class="privacy-consent"><input type="checkbox" id="' + id + '" required onchange="updateConsent(this)">' +
    '<label for="' + id + '">' + copy + '</label>' +
    '<button type="button" class="privacy-link" onclick="openPrivacy()">Privacy Policy</button><span>.</span></div>';
}
let privacyReturnScreen = "welcome";
function openPrivacy() {
  privacyReturnScreen = $("#app").dataset.screen || "welcome";
  show("privacy");
}
function privacyHTML() {
  return '<section class="entry-screen privacy-entry">' +
    '<div class="entry-brand"><button type="button" class="entry-back" onclick="show(privacyReturnScreen)" aria-label="Back">' + atlasIcon("back") + '</button>' +
    '<span class="entry-logo">' + PAW + '</span><span>Dhafra Familiars</span></div>' +
    '<header class="auth-heading"><h1>Privacy Policy</h1><p>How Dhafra Familiars handles your information.</p></header>' +
    '<div class="privacy-document"><iframe title="Dhafra Familiars Privacy Policy" src="' + "https://docs.google.com/document/d/e/2PACX-1vTF1FLsF60Eek7AbHcg9LQR-cP887qsagDfdgEsz-oSsaRXvXdv3qR8sQeJChkU_qeATC4TwVtpbcW9/pub?embedded=true" +
    '" loading="lazy" referrerpolicy="strict-origin-when-cross-origin"></iframe></div>' +
    '<p class="privacy-refresh-note">This policy is loaded from the published document whenever you open this page.</p></section>';
}
async function enterAccount(user) {
  await loadAccount(user);
  show("dex");
}
async function signUp() {
  if (authBusy) return;
  if (!cloud) return authErr("Cloud login is not configured.");
  const email = $("#un").value.trim(), p = $("#pw").value, p2 = $("#pw2").value;
  if (!email || !$("#un").checkValidity()) return authErr("Enter a valid email address.");
  if (p.length < 10 || !/[a-z]/.test(p) || !/[A-Z]/.test(p) || !/[0-9]/.test(p) || !/[^A-Za-z0-9]/.test(p))
    return authErr("Password needs at least 10 characters, with an uppercase letter, a lowercase letter, a number, and a symbol.");
  if (p !== p2) return authErr("Passwords don't match.");
  if (!$("#privacy-consent")?.checked) return authErr("Please accept the Privacy Policy before creating your account.");
  authErr("Creating your account…", "status"); authWait(true);
  try {
    const { data, error } = await cloud.auth.signUp({ email, password: p });
    if (error) throw error;
    if (!data.session) {
      show("login");
      authErr("Check your email to confirm your account, then sign in.", "notice");
    } else await enterAccount(data.session.user);
  } catch (e) { authErr(e.message || "Couldn't create your account."); }
  finally { authWait(false); }
}
async function logIn() {
  if (authBusy) return;
  if (!cloud) return authErr("Cloud login is not configured.");
  const email = $("#un").value.trim(), password = $("#pw").value;
  if (!email || !password) return authErr("Enter your email and password.");
  authErr("Signing in…", "status"); authWait(true);
  try {
    const { data, error } = await cloud.auth.signInWithPassword({ email, password });
    if (error) throw error;
    await enterAccount(data.user);
  } catch (e) { authErr(e.message || "Couldn't log in."); }
  finally { authWait(false); }
}
async function logOut() {
  if (authBusy) return;
  authWait(true);
  try {
    const { error } = await cloud.auth.signOut({ scope: "local" });
    if (error) throw error;
    loadGuest();
    show("welcome");
  } catch (e) { modal("<p>Couldn't log out. Please try again.</p>", "Got it"); }
  finally { authWait(false); }
}

const svg = (cls, d) => '<svg class="' + cls + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
const PAW = svg("paw", '<circle cx="11" cy="4" r="2"/><circle cx="18" cy="8" r="2"/><circle cx="20" cy="16" r="2"/><path d="M9 10a5 5 0 0 1 5 5v3.5a3.5 3.5 0 0 1-6.84 1.05q-.65-2.04-2.66-2.71A3.5 3.5 0 0 1 5.5 10Z"/>');
const EYE = svg("eye", '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>');
const EYE_OFF = svg("eyeoff", '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/><path d="M3 3l18 18"/>');

function pwField(id, label, auto) {
  return '<label for="' + id + '">' + label + '</label><div class="field"><input type="password" id="' + id + '" placeholder="' + label + '" autocomplete="' + auto + '" required' + (id === "pw" && auto === "new-password" ? ' aria-describedby="password-requirements"' : "") + '> <button type="button" class="peek" onclick="togglePw(this)" aria-label="Show password">' + EYE + EYE_OFF + '</button></div>';
}
function togglePw(btn) {
  const i = btn.previousElementSibling, showing = i.type === "password";
  i.type = showing ? "text" : "password";
  btn.classList.toggle("on", showing);
  btn.setAttribute("aria-label", showing ? "Hide password" : "Show password");
}
/* The atlas welcome and account screens share the same field-guide identity. */
function atlasBrand(back) {
  return '<div class="entry-brand">' +
    (back ? '<button type="button" class="entry-back" onclick="show(\'welcome\')" aria-label="Back to opening screen">' + atlasIcon('back') + '</button>' : '') +
    '<span class="entry-logo">' + PAW + '</span><span>Dhafra Familiars</span></div>';
}
function welcomeHTML() {
  return `<section class="welcome-entry entry-screen">
    <div class="welcome-copy">
      ${atlasBrand(false)}
      <div class="entry-intro">
        <h1>Discover the wild.<br><em>Leave it wild.</em></h1>
        <p>Meet the animals of Al Dhafra. Collect ${A.length} species, keep a field journal and learn how to protect the places they call home.</p>
      </div>
      <div class="entry-actions">
        <button class="btn welcome-start" onclick="show('guest')">Start exploring ${atlasIcon('back',true)}</button>
        <button class="entry-secondary" onclick="show('signup')">Create an account</button>
        <p class="entry-switch">Already a member? <button class="lnk" onclick="show('login')">Sign in</button></p>
      </div>
    </div>
    <figure class="welcome-wild">
      <img src="assets/dhafra-cover.jpg" alt="" width="1200" height="800" onerror="this.hidden=true">
      <figcaption><span>Arabian oryx &middot; Illustration</span><span>${atlasIcon('pin',true)} Al Dhafra, UAE</span></figcaption>
    </figure>
  </section>`;
}
function guestHTML() {
  return `<section class="entry-screen guest-entry">${atlasBrand(true)}
    <div class="guest-content"><h1>Your first expedition</h1>
      <p>Go at your own pace. Every discovery is a chance to learn.</p>
      <div class="expedition-steps">
        ${[
          ['camera','Observe','Take a photo or upload one. Stay back and keep the flash off.'],
          ['book','Discover','Unlock animal profiles and local conservation advice.'],
          ['leaf','Protect','Record your observations and earn badges for learning.']
        ].map(([icon,title,body])=>`<div><span>${atlasIcon(icon)}</span><section><h2>${title}</h2><p>${body}</p></section></div>`).join('')}
      </div>
      <div class="guest-note">${atlasIcon('info')}<p><b>Exploring as a guest</b><br>Your progress stays on this device and will not transfer automatically to an account.</p></div>
    </div>
    <div class="entry-actions">${privacyConsentHTML("guest-privacy-consent","I have read and agree to the")}
      <button class="btn" id="guest-continue" disabled onclick="show('explore')">Continue as guest</button>
      <button class="entry-secondary" onclick="show('signup')">Create an account</button>
    </div>
  </section>`;
}
function authHTML(signup) {
  return '<section class="entry-screen auth-entry">' + atlasBrand(true) +
    '<header class="auth-heading"><h1>' + (signup ? "Create your account" : "Sign in to your atlas") + '</h1>' +
    '<p>' + (signup ? "Keep your discoveries with you across devices." : "Continue discovering Al Dhafra’s wildlife.") + '</p></header>' +
    '<form class="auth atlas-auth" novalidate onsubmit="event.preventDefault();' + (signup ? "signUp()" : "logIn()") + '">' +
    '<label for="un">Email address</label><input type="email" id="un" placeholder="you@example.com" autocomplete="email" required>' +
    pwField("pw","Password", signup?"new-password":"current-password") +
    (signup ? '<p class="mut small password-note" id="password-requirements">At least 10 characters, with uppercase, lowercase, a number and a symbol.</p>' +
    pwField("pw2","Confirm password","new-password") : '') +
    (signup ? privacyConsentHTML("privacy-consent", "I have read and agree to the") : '') +
    '<p class="err" id="err" role="alert"></p>' +
    '<button type="submit" class="btn"' + (signup ? ' id="signup-submit" disabled' : '') + '>' + (signup ? "Create account" : "Sign in") + '</button>' +
    (signup ? '<p class="account-privacy">' + atlasIcon('shield') + '<span>Photos and guest progress stay on this device.</span></p>' : '') +
    '</form><div class="entry-actions auth-switches">' +
    (signup ? '<p class="entry-switch">Already have an account? <button class="lnk" onclick="show(\'login\')">Sign in</button></p>' :
      '<p class="entry-switch">New to Dhafra Familiars? <button class="lnk" onclick="show(\'signup\')">Create account</button></p>') +
    '<button class="entry-secondary" onclick="show(\'guest\')">Continue as guest</button></div></section>';
}

/* ---------- Camera interface ---------- */
function photoTips() {
  modal('<div class="tip-mark">' + atlasIcon('shield') + '</div><h2>Observe responsibly</h2><p>' +
    esc(TIP) + '</p><p>Keep your distance and never chase or disturb an animal. Distance estimates are approximate. Live capture asks for location to suggest a nearby area on this device. You can deny it and still take photos.</p>' + matchHelp(), 'Got it');
}
function exploreHTML() {
  return '<div class="explore-shell">' +
    '<div class="view atlas-view" data-state="starting"><video id="vid" autoplay playsinline muted></video>' +
    '<div class="finder" aria-hidden="true"><span></span><span></span><span></span><span></span></div>' +
    '<button type="button" class="rule atlas-rule" onclick="photoTips()">' + atlasIcon("flashoff") + '<span>No flash · Keep your distance</span></button>' +
    '<div class="msg" id="cm">Waiting for camera access…</div><div id="warn" class="warn" role="alert" aria-live="assertive"></div>' +
    '<div id="busy" role="status" aria-live="polite"><div class="scan-feedback"><div class="scan-print"><canvas width="180" height="180"></canvas></div><strong>Identifying animal</strong><span>Comparing field marks with your guide</span></div></div>' +
    '<span class="camera-indicator" id="cam-status" role="status">Starting camera</span></div>' +
    '<div class="ctl atlas-controls">' +
    (CFG.upload ? '<button class="camera-action" onclick="$(\'#fu\').click()" aria-label="Upload photo">' + atlasIcon('upload') + '<span>Upload</span></button>' : '<span></span>') +
    '<div class="capture-control"><button id="sh" class="shut" onclick="snap()" aria-label="Take photo"></button><span>Capture</span></div>' +
    '<button class="camera-action" onclick="photoTips()" aria-label="Photo tips">' + atlasIcon('info') + '<span>Tips</span></button></div>' +
    '<input id="fi" type="file" accept="image/*" capture="environment" hidden onchange="pickFile(this)"><input id="fu" type="file" accept="image/*" hidden onchange="pickFile(this)"></div>';
}
function cameraState(state, label, message) {
  const target=$(".atlas-view"), status=$("#cam-status"), cm=$("#cm");
  if(target) target.dataset.state=state;
  if(status) { status.textContent=label; status.dataset.state=state; }
  if(cm) {
    cm.hidden=!message;
    cm.textContent=message || "";
    if(state==="unavailable") {
      const blocked=label==="Camera unavailable";
      cm.innerHTML=`<div class="offline-mark">${atlasIcon(blocked?"camera":"scan")}</div>
        <h1>${esc(label)}</h1><p>${blocked?"Choose a photo from your device, or allow camera access and retry.":esc(message)}</p>
        <button class="btn" onclick="show('explore')">Try again</button>`;
    }
  }
  if(status) status.hidden=state==="unavailable";
}

/* ---------- Screens ---------- */
let activeModalClose = null;
function focusScreenHeading() {
  const heading = $("#scr h1, #scr h2");
  if (heading) { heading.setAttribute("tabindex", "-1"); heading.focus({ preventScroll: true }); }
}
function show(n) {
  if (activeModalClose) activeModalClose(false);
  $("#app").dataset.screen = n;
  stopCam(); flash = false; rs = false;
  const views = {
    welcome: welcomeHTML,
    signup: () => authHTML(true),
    login: () => authHTML(false),
    guest: guestHTML,
    privacy: privacyHTML,
    explore: exploreHTML,
    profile: profileHTML,
    dex: dexHTML
  };
  if (!views[n]) return show("welcome");
  $("#scr").innerHTML = views[n](); $("#scr").scrollTop = 0;
  $("#nav").hidden = !["explore","dex","profile"].includes(n);
  [["#n3","profile","paw","Profile"],["#n1","explore","scan","Explore"],["#n2","dex","book","Familiars"]].forEach(([selector,screen,icon,label]) => {
    const btn=$(selector);
    btn.className = n===screen ? "on" : "";
    btn.innerHTML=atlasIcon(icon)+'<span>'+label+'</span>';
    if(n===screen) btn.setAttribute("aria-current","page");
    else btn.removeAttribute("aria-current");
  });
  if (n === "explore") startCam();
  if (n === "dex") applyDexFilters();
  focusScreenHeading();
}

/* Atlas profile: one icon language for observation, habitat and diet. */
const ATLAS_ICONS = {
  upload: '<path d="M12 16V4m-5 5 5-5 5 5M4 16v5h16v-5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><circle cx="12" cy="7.5" r=".6"/>',
  flashoff: '<path d="m13 2-8 11h6l-1 9 8-11h-6l1-9ZM3 3l18 18"/>',
  scan: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M9 12h6m-3-3v6"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  back: '<path d="m12 19-7-7 7-7M5 12h14"/>',
  desert: '<circle cx="17" cy="6" r="2"/><path d="M2 18c4-5 7-7 10-7s6 4 10 7M2 21h20"/>',
  coast: '<path d="M3 11c3-4 6-4 9 0s6 4 9 0M3 17c3-4 6-4 9 0s6 4 9 0M5 5h14"/>',
  sea: '<path d="M2 7c3 4 7 4 10 0s7-4 10 0M2 13c3 4 7 4 10 0s7-4 10 0M2 19c3 4 7 4 10 0s7-4 10 0"/>',
  leaf: '<path d="M20 4c-9 0-15 3-15 10a5 5 0 0 0 5 5c7 0 10-6 10-15ZM4 21l10-10"/>',
  seed: '<path d="M12 20V10M12 13C5 13 4 8 4 5c5 0 8 3 8 8ZM12 10c0-4 3-7 8-7 0 5-3 7-8 7"/>',
  fruit: '<path d="M12 7c-4-5-10 0-8 7 1 4 4 7 8 5 4 2 7-1 8-5 2-7-4-12-8-7ZM12 7c0-3 2-5 5-5"/>',
  fish: '<path d="M2 12c5-7 12-7 17 0-5 7-12 7-17 0Zm17 0 3-4v8l-3-4Z"/><circle cx="6.5" cy="11" r=".7"/>',
  bird: '<path d="M3 13c4 0 6-4 9-6 3-2 6 0 6 3l4 2-4 2c-1 4-4 6-8 6H5l3-4-5-3Z"/><circle cx="16" cy="10" r=".5"/>',
  insect: '<path d="M8 8h8M12 8v12M8 9a6 6 0 0 0 0 11h8a6 6 0 0 0 0-11M6 11H3m3 5H3m15-5h3m-3 5h3M9 7 7 3m8 4 2-4"/>',
  paw: '<ellipse cx="12" cy="16" rx="5" ry="4"/><circle cx="5" cy="10" r="2"/><circle cx="10" cy="5" r="2"/><circle cx="15" cy="5" r="2"/><circle cx="19" cy="10" r="2"/>',
  reptile: '<path d="M4 18c3-5 5-8 9-8 3 0 4 2 4 4 0 3 4 4 5 0M10 12 6 8m7 7-4 4m4-9 2-4"/>',
  egg: '<path d="M20 14a8 8 0 0 1-16 0c0-5 4-11 8-11s8 6 8 11Z"/>',
  squid: '<path d="M12 2 5 12h14L12 2ZM8 12v5l-3 3m7-8v9m4-9v5l3 3"/>',
  shell: '<path d="M3 17c-1-7 4-12 9-12s10 5 9 12l-9 3-9-3Zm9-12v15M7 7l5 13m5-13-5 13"/>',
  shield: '<path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"/><path d="m9 12 2 2 4-4"/>',
  pin: '<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
  camera: '<rect x="3" y="6" width="18" height="14" rx="2"/><path d="m8 6 2-3h4l2 3"/><circle cx="12" cy="13" r="3.5"/>',
  book: '<path d="M12 5v16M3 5c3-2 6-2 9 0 3-2 6-2 9 0v15c-3-2-6-2-9 0-3-2-6-2-9 0Z"/>'
};
const atlasIcon = (name, compact=false) => '<svg ' + (compact ? 'width="16" height="16" ' : "") + 'class="atlas-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ATLAS_ICONS[name] || ATLAS_ICONS.leaf) + '</svg>';
const DIET_ICONS = {'Plants':'leaf','Rodents':'paw','Lizards':'reptile','Insects':'insect','Small mammals':'paw','Birds':'bird','Fruit':'fruit','Roots':'seed','Bark':'leaf','Eggs':'egg','Seeds':'seed','Crustaceans':'shell','Algae':'leaf','Fish':'fish','Hares':'paw','Reptiles':'reptile','Seagrass':'leaf','Squid':'squid','Sponges':'shell'};
function atlasItems(values, habitat) {
  return values.map(x => '<span class="atlas-trait">' + atlasIcon(habitat ? x[1].toLowerCase() : DIET_ICONS[x[1]]) + '<span>' + esc(x[1]) + '</span></span>').join('');
}
function profileTab(tab) {
  document.querySelectorAll('.atlas-tab').forEach(b => {
    const chosen = b.dataset.tab === tab;
    b.classList.toggle('is-current', chosen);
    b.setAttribute('aria-pressed', String(chosen));
  });
  document.querySelectorAll('.atlas-panel').forEach(panel => {panel.hidden = panel.dataset.tab !== tab;});
}
function discoveryRibbon(before) {
  if(!before) return "";
  const {xp,level,quests}=currentJourney();
  const wins=quests.filter(([,n,t],i)=>n>=t && before.quests[i][1]<t).map(([name])=>name);
  if(level>before.level) wins.unshift("Level "+level+" reached");
  return `<div class="discovery-ribbon" role="status">${atlasIcon("shield")}
    <strong>+${xp-before.xp} XP</strong><span>${wins.length?wins.join(' · '):S.f.length+' of '+A.length+' species found'}</span></div>`;
}
// Replay only the artwork, never the discovery or its rewards.
function replayReveal() {
  const card=$(".specimen-card");
  card.classList.remove("specimen-reveal");
  void card.offsetWidth;
  card.classList.add("specimen-reveal");
}
function glints() {
  return '<span class="glints" aria-hidden="true">'+Array.from({length:12},(_,i)=>
    `<i style="--angle:${i*30}deg;--delay:${200+(i%4)*55}ms"></i>`).join("")+'</span>';
}
function bio(id, nw, fromProfile=false, before=null, capture=null) {
  if (activeModalClose) activeModalClose(false);
  $("#app").dataset.screen = "bio";
  const a = byId(id);
  if (!a) return show("dex");
  const facts = FACTS[a.id] || FACTS[Object.keys(LEGACY_ANIMAL_IDS).find(key => LEGACY_ANIMAL_IDS[key] === a.id)] || [];
  stopCam(); $("#nav").hidden = true;
  const photo = S.p[a.id];
  const hasPhoto = typeof photo === "string" && photo.startsWith("data:image/jpeg;base64,");
  const number = String(A.indexOf(a) + 1).padStart(2, "0");
  const habitat = a.h[0]?.[1]?.toLowerCase() || "desert";
  const picture = `<div id="guide-art" ${hasPhoto?'hidden':''}>${portraitArt(a)}<small>Illustration</small></div>` +
    (hasPhoto ? `<img id="personal-photo" src="${esc(photo)}" alt="Your discovery photo">` : "");
  if(nw || fromProfile) lastPlate=null;
  const backAction = fromProfile ? "show('profile')" : "returnToCollection()";
  const backLabel = fromProfile ? "Profile" : "Familiars";
  $("#scr").innerHTML = '<article class="atlas-profile">' +
    '<header class="atlas-top"><button class="atlas-back" onclick="' + backAction + '">' + atlasIcon('back') + backLabel + '</button><span class="atlas-number">Species ' + number + ' / ' + A.length + '</span></header>' +
    '<section class="specimen-card' + (nw ? ' specimen-reveal' : '') + '">' +
      '<div class="specimen-heading"><div><h1>' + esc(a.n) + '</h1>' + (a.s ? '<p class="scientific">' + esc(a.s) + '</p>' : '') + '</div><span class="atlas-rarity t-' + a.r + '">' + esc(a.r) + '</span></div>' +
      '<div class="specimen-image habitat-' + habitat + '">' + picture + glints() + (nw ? '<span class="specimen-new">New discovery</span>' : '') + '</div>' +
      '<div class="plate-actions">' +
      (hasPhoto ? '<button class="plate-switch" onclick="switchPlate(this)">Show illustration</button>' : '') +
      '<button class="plate-switch replay" onclick="replayReveal()">Replay reveal</button></div>' +
    '<div class="specimen-traits"><div><h3>Habitat</h3><div class="atlas-traits">' + atlasItems(a.h,true) + '</div></div><div><h3>Diet</h3><div class="atlas-traits">' + atlasItems(a.d,false) + '</div></div></div>' +
    '</section>' +
    discoveryRibbon(before) +
    '<section class="atlas-protection"><div class="atlas-section-title">' + atlasIcon("shield") + '<h2>Observe responsibly</h2></div><p>' + esc(a.g) + '</p></section>' +
    '<div class="atlas-tabs" aria-label="Species information">' +
    '<button class="atlas-tab is-current" data-tab="profile" aria-pressed="true" onclick="profileTab(\'profile\')">Overview</button>' +
    (facts.length ? '<button class="atlas-tab" data-tab="facts" aria-pressed="false" onclick="profileTab(\'facts\')">Fun facts <span>' + facts.length + '</span></button>' : '') + '</div>' +
    '<section class="atlas-panel" data-tab="profile"><h2>About this animal</h2><p>' + esc(a.t) + '</p><div class="atlas-location"><div class="atlas-section-title">' + atlasIcon('pin') + '<h3>Known habitat in Al Dhafra</h3></div><p>' + esc(a.w) + '</p></div></section>' +
    (facts.length ? '<section class="atlas-panel" data-tab="facts" hidden><h2>Did you know?</h2><ul>' + facts.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul></section>' : '') +
    fieldEntry(a,capture) +
    '<button class="btn atlas-continue" onclick="' + (nw ? "show('explore')" : backAction) + '">' + (nw ? "Keep exploring" : "Back to " + backLabel) + '</button></article>';
  $("#scr").scrollTop = 0;
  focusScreenHeading();
}
function hint(id) {
  const a = byId(id); if(!a) return;
  modal(`<div class="wild-clue">${habitatScene(a)}</div>
    <h2>${esc(a.h[0][1])} clue</h2><p>${esc(a.i)}</p>
    <small>Observe from a distance. Never approach a nest or den.</small>`, "Got it");

}
function modal(h, b, variant) {
  if (activeModalClose) activeModalClose(false);
  const previous = document.activeElement;
  const m = document.createElement("div");
  m.className = "md";
  m.innerHTML = '<div class="mc' + (variant ? ' ' + variant : '') + '" role="dialog" aria-modal="true" aria-label="Wildlife guide message">' +
    h + '<button type="button" class="btn modal-confirm">' + esc(b) + '</button></div>';
  const dialog=m.querySelector(".mc"), heading=dialog.querySelector("h2"), button=m.querySelector(".modal-confirm");
  if(heading) { heading.id="guide-modal-title"; dialog.setAttribute("aria-labelledby",heading.id); dialog.removeAttribute("aria-label"); }
  const close = (restore=true) => {
    m.remove();
    $("#scr").inert=false; $("#nav").inert=false;
    activeModalClose=null;
    if(restore && previous && previous.isConnected && typeof previous.focus==="function") previous.focus({ preventScroll:true });
  };
  activeModalClose=close;
  m.addEventListener("click", event => { if(event.target===m) close(); });
  m.addEventListener("keydown", event => {
    if(event.key==="Escape"){event.preventDefault(); close();}
    if(event.key==="Tab"){event.preventDefault(); button.focus();}
  });
  button.addEventListener("click", () => close());
  $("#scr").inert=true; $("#nav").inert=true;
  $("#app").appendChild(m);
  button.focus();
}
async function reset() {
  const r = $("#rs");
  if (!rs) { rs = true; r.textContent = "Tap again to clear discoveries (keeps notes)"; return; }
  const owner = account?.id || null;
  r.disabled = true;
  try {
    if (owner) {
      const { error } = await cloud.from("discoveries").delete().eq("user_id", owner);
      if (error) throw error;
    }
    if ((account?.id || null) !== owner) return;
    S.f = []; S.p = {}; saveLocal(); show("dex");
  } catch (e) { modal("<p>Couldn't reset progress. Check your connection and try again.</p>", "Got it"); }
  finally { rs = false; r.disabled = false; r.textContent = "Reset progress"; }
}

/* ---------- Models ---------- */
function loadModels() {
  if (modelsP) return modelsP;
  modelsP = (async () => {
    det = await cocoSsd.load({ base: "lite_mobilenet_v2" });
    // Prefer the 22-class Keras model; retain the previous model as a fallback.
    for (const dir of ["model-v2", "model"]) {
      let candidate = null;
      try {
        const response = await fetch(dir + "/metadata.json");
        if (!response.ok) throw new Error("Metadata unavailable: " + dir);
        const meta = await response.json();
        candidate = await tf.loadLayersModel(dir + "/model.json");
        if (!Array.isArray(meta.labels) || candidate.outputs.length !== 1 ||
            candidate.outputs[0].shape.slice(-1)[0] !== meta.labels.length ||
            candidate.inputs[0].shape.slice(1).join(",") !== "224,224,3")
          throw new Error("Invalid model shape or labels: " + dir);
        tm = candidate;
        tmLabels = meta.labels;
        break;
      } catch (e) {
        if (candidate) candidate.dispose();
        console.warn("Species model unavailable:", dir, e);
      }
    }
    if (!tm) mob = await mobilenet.load({ version: 2, alpha: 1.0 });
  })();
  modelsP.catch(() => { modelsP = null; });
  return modelsP;
}

// Returns {id, p} for the best matching Familiar in the image, or null.
function speciesForLabel(label) {
  const key=String(label).trim().toLowerCase();
  return A.find(a=>a.id===key || a.n.toLowerCase()===key);
}
function classifyScores(scores,labels) {
  if(!scores.length || scores.length!==labels.length ||
     scores.some(n=>!Number.isFinite(n)||n<0||n>1)) return null;
  const best=Math.max(...scores);
  const animal=speciesForLabel(labels[scores.indexOf(best)]);
  return animal && best>=CFG.minConf ? {id:animal.id,p:best} : null;
}
function matchHelp() {
  const names=tm ? tmLabels.map(speciesForLabel).filter(Boolean).map(a=>esc(a.n)) : [];
  return names.length ? '<details><summary>What can I scan? ('+names.length+' species)</summary><ul>'+
    names.map(name=>'<li>'+name+'</li>').join('')+'</ul></details>' : '';
}
async function recognise(src) {
  if (tm) {
    const out = tf.tidy(() => tm.predict(tf.browser.fromPixels(src).resizeBilinear([224, 224]).toFloat().div(127.5).sub(1).expandDims(0)));
    try { return classifyScores(Array.from(await out.data()),tmLabels); }
    finally { out.dispose(); }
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
// Camera pixels are cropped by object-fit: cover. Project the detector box
// into the visible frame before drawing brackets, including after rotation.
function frameSubject(v) {
  const frame=$(".finder"), view=$(".atlas-view"), status=$("#cam-status");
  if (!frame || view.dataset.state!=="live" || !v.videoWidth) return;
  const w=v.clientWidth, h=v.clientHeight;
  let bounds=null;
  if(box && w && h) {
    const scale=Math.max(w/v.videoWidth,h/v.videoHeight);
    const left=box[0]*scale+(w-v.videoWidth*scale)/2;
    const top=box[1]*scale+(h-v.videoHeight*scale)/2;
    const x=Math.max(8,left-10), y=Math.max(8,top-10);
    const right=Math.min(w-8,left+box[2]*scale+10);
    const bottom=Math.min(h-8,top+box[3]*scale+10);
    if(right-x>38 && bottom-y>38) bounds=[y,w-right,h-bottom,x];
  }
  frame.style.inset=bounds?bounds.map(n=>n+"px").join(" "):"";
  frame.classList.toggle("tracking",!!bounds);
  const label=bounds?"Possible animal in view":"Camera ready";
  if(status.textContent!==label) status.textContent=label;
}
function startCam() {
  const video = $("#vid");
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    cameraState("unavailable","Camera unavailable","Use Upload to select an animal photo.");
    return;
  }
  navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false }).then(s => {
    if ($("#vid") !== video) { s.getTracks().forEach(t => t.stop()); return; }
    stream = s; video.srcObject = s;
    cameraState("loading","Loading model","Preparing animal recognition…");
    return loadModels().then(() => {
      if ($("#vid") !== video) return;
      cameraState("live","Camera ready","");
      tick();
    }).catch(() => {
      if ($("#vid") === video) cameraState("unavailable","Model unavailable","Couldn't load the animal models. Check your connection and try again.");
    });
  }).catch(() => {
    if ($("#vid") === video) cameraState("unavailable","Camera unavailable","Camera access is blocked. You can still upload a photo.");
  });
}
function stopCam() {
  clearTimeout(timer); timer = null;
  if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
  busy = false; tooClose = false; farCount = 0; box = null; guessed = null;
}
function torch(on) { if (!stream) return; const t = stream.getVideoTracks()[0]; try { t.applyConstraints({ advanced: [{ torch: on }] }).catch(() => {}); } catch (e) {} }
function toggleFlash() {
  flash = false;
  torch(false);
  photoTips();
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
      if ($("#vid")!==v || !stream) return;
      const a = r.filter(o => COCO_ANIMALS.includes(o.class) && o.score > 0.5).sort((p, q) => q.bbox[2] * q.bbox[3] - p.bbox[2] * p.bbox[3])[0];
      box = a ? a.bbox : null;
      frameSubject(v);
      await check(v);
    }
  } catch (e) {}
  if (stream && $("#vid")===v) timer = setTimeout(tick, CFG.tickMs);
}
async function check(v) {
  const now = Date.now();
  if (!box) { if (tooClose && now - lastSeen > CFG.lostMs) setWarn(false); return; }
  lastSeen = now;
  let g = null;
  try { g = await recognise(crop(v, box, 0.15)); } catch (e) {}
  if ($("#vid")!==v || !stream || !box) return;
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
    const distance=est<1?"under 1":Math.round(est);
    const warning=`<div>${atlasIcon("shield")}<b>Give it more space</b>
      <span>Estimated distance: ${distance} m. Move back to at least ${safe} m.</span>
      <small>Capture paused · Distances are approximate</small></div>`;
    if(w.innerHTML!==warning) w.innerHTML=warning;
    w.classList.add("on");
  } else { tooClose = false; farCount = 0; w.classList.remove("on"); w.innerHTML = ""; }
  const s = $("#sh"); if (s) { s.classList.toggle("off", on); s.disabled = on || busy; }
}

/* ---------- Taking a photo ---------- */
function snap() {
  if (busy || tooClose) return;
  if (flash) { modal("<p>Flash is on. " + TIP + "</p><p>Turn flash off to take the photo.</p>", "Got it"); return; }
  const v = $("#vid");
  if (stream && v && v.videoWidth) shoot(crop(v, box, 0.15)); else $("#fi").click();
}
function pickFile(inp) {
  if(busy) return;
  const f = inp.files && inp.files[0]; inp.value = ""; if (!f) return;
  const im = new Image();
  im.onerror=()=>{
    URL.revokeObjectURL(im.src);
    if(inp.isConnected) modal("<h2>Photo unavailable</h2><p>Choose a readable JPEG or PNG image.</p>","Got it");
  };
  im.onload = () => {
    if(!inp.isConnected){ URL.revokeObjectURL(im.src); return; }
    const s = Math.min(1, 800 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement("canvas");
    c.width = Math.round(im.naturalWidth * s); c.height = Math.round(im.naturalHeight * s);
    c.getContext("2d").drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(im.src); shoot(c, true);
  };
  im.src = URL.createObjectURL(f);
}
async function shoot(c, upload) {
  const owner = account?.id || null;
  const bz=$("#busy");
  if(busy || !bz) return;
  const active=()=>bz.isConnected && (account?.id || null)===owner;
  const capture={upload:!!upload,date:new Date().toLocaleDateString("en-GB"),place:upload?Promise.resolve(""):locateCapture()};
  busy=true;
  bz.style.display="grid";
  document.querySelectorAll(".atlas-controls button").forEach(btn=>btn.disabled=true);
  try {
    const preview=bz.querySelector("canvas");
    const side=Math.min(c.width,c.height);
    preview.getContext("2d").drawImage(c,(c.width-side)/2,(c.height-side)/2,side,side,0,0,180,180);
    await loadModels();
    if(!active()) return;
    let r = null;
    if (upload && det && !tm) { // Only the generic fallback needs a detector crop. The trained classifier expects the full photo.
      const o = (await det.detect(c)).filter(x => COCO_ANIMALS.includes(x.class) && x.score > 0.4).sort((p, q) => q.bbox[2] * q.bbox[3] - p.bbox[2] * p.bbox[3])[0];
      if (o) r = await recognise(crop(c, o.bbox, 0.15));
    }
    if (!r) r = await recognise(c);
    if(!active()) return;
    if (!r) {
      modal(`<div class="tip-mark">${atlasIcon("scan")}</div><h2>No clear match</h2>
        <p>Try a photo with one animal in focus. Crop the image you already have rather than moving closer.</p>`, "Try again", "no-match");
      return;
    }
    const nw=!S.f.includes(r.id);
    const before=currentJourney();
    if(nw) {
      bz.querySelector("strong").textContent="Saving discovery";
      try { await addDiscovery(r.id,thumb(c),owner); }
      catch {
        if(active()) modal("<p>Animal identified, but progress couldn't be saved. Check your connection and try again.</p>", "Got it");
        return;
      }
    }
    if(active()){
      const start=preview.getBoundingClientRect();
      bio(r.id,nw,false,nw?before:null,capture);
      // Animate the actual frame, not a previous discovery thumbnail.
      const target=$(".specimen-image");
      if(!nw && $("#personal-photo")) $("#personal-photo").src=thumb(c);
      if(!matchMedia("(prefers-reduced-motion: reduce)").matches && target.animate){
        const end=target.getBoundingClientRect();
        const x=start.left+start.width/2-end.left-end.width/2;
        const y=start.top+start.height/2-end.top-end.height/2;
        target.animate([
          {transform:`translate(${x}px,${y}px) scale(${start.width/end.width}) rotate(-5deg)`,borderRadius:"48px"},
          {transform:"translateY(-5px) scale(1.02)",offset:.78},
          {transform:"none"}
        ],{duration:610,easing:"cubic-bezier(.22,.72,.23,1)"});
      }
      if(capture) showPlace(capture);
    }
  } catch {
    if(active()) modal("<h2>Scan interrupted</h2><p>Check your connection and try the photo again.</p>", "Got it");
  } finally {
    // A pending scan must not change a newly opened camera session.
    if(bz.isConnected) {
      busy=false;
      bz.style.display="none";
      bz.querySelector("strong").textContent="Identifying animal";
      document.querySelectorAll(".atlas-controls button").forEach(btn=>btn.disabled=btn.id==="sh" && tooClose);
    }
  }
}

/* ---------- Start ---------- */
fetch("animals.json").then(r => {
  if (!r.ok) throw new Error("Couldn't load animals");
  return r.json();
}).then(async d => {
  A = d;
  loadGuest();
  if (cloud) {
    try {
      const { data, error } = await cloud.auth.getSession();
      if (error) throw error;
      if (data.session) { await enterAccount(data.session.user); return; }
    } catch (e) { show("login"); authErr("Couldn't restore your online progress. Please log in again."); return; }
  }
  show("welcome");
}).catch(() => { $("#scr").innerHTML = '<div class="c ctr"><p>Couldn&#39;t load animals.json. Serve this folder over HTTP (or GitHub Pages) instead of opening the file directly.</p></div>'; });

