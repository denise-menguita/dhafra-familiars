let confirmationTimer;
function confirmChange(message) {
  const live=$("#save-feedback");
  clearTimeout(confirmationTimer);
  const label=document.createElement("span");
  label.textContent=message;
  live.replaceChildren(label);
  confirmationTimer=setTimeout(()=>live.replaceChildren(),2400);
}
// Only coarse, player-chosen areas. Never infer the sighting from the device or photo.
const areas = ["Liwa", "Madinat Zayed", "Ghayathi", "Ruwais", "Al Mirfa", "Al Sila", "Dalma Island", "Sir Bani Yas Island", "Other Al Dhafra coast", "Other Al Dhafra desert", "Offshore waters", "Outside Al Dhafra"];
// Approximate town centres, not boundaries or wildlife coordinates.
const centres=[
  ["Liwa",23.14,53.79],["Madinat Zayed",23.65,53.71],["Ghayathi",23.84,52.81],
  ["Ruwais",24.11,52.73],["Al Mirfa",24.09,53.49],["Al Sila",24.06,51.77],
  ["Dalma Island",24.48,52.31],["Sir Bani Yas Island",24.33,52.60],
  ["Ras Al Khaimah, UAE",25.79,55.94],["Abu Dhabi, UAE",24.45,54.38],
  ["Dubai, UAE",25.2,55.27],["Sharjah, UAE",25.35,55.4],["Ajman, UAE",25.4,55.51],
  ["Al Ain, UAE",24.21,55.75],["Fujairah, UAE",25.13,56.33],
  ["Umm Al Quwain, UAE",25.56,55.55],["George Town, Penang, Malaysia",5.41,100.33]
];
for(const [name] of centres) if(!areas.includes(name)) areas.push(name);
function nearbyArea({latitude,longitude,accuracy}) {
  if(!Number.isFinite(accuracy)||accuracy>5000)return "";
  let nearest="", limit=18;
  for(const [name,lat,lon] of centres){
    const km=111*Math.hypot(latitude-lat,(longitude-lon)*Math.cos(lat*Math.PI/180));
    if(km+accuracy/1000<limit){limit=km;nearest=name;}
  }
  return nearest;
}
function locateCapture(){
  return new Promise(resolve=>{
    try{
      navigator.geolocation.getCurrentPosition(
        pos=>resolve(nearbyArea(pos.coords)),
        ()=>resolve(""),{maximumAge:0,timeout:9000,enableHighAccuracy:false});
    }catch{resolve("");}
  });
}
function showPlace(request){
  const form=$(".field-entry");
  if(!form)return;
  const status=form.querySelector("#place-status");
  const area=form.querySelector("#area");
  const toggle=form.querySelector("#area-toggle");
  if(!status||!area||!toggle)return;
  let changed=false;
  const apply=name=>{
    if(!status.isConnected)return;
    const value=String(name||"").trim();
    area.value=value;
    status.textContent=value||"Location not recorded";
    toggle.textContent=value?"Wrong location?":"Type it manually";
  };
  area.addEventListener("input",()=>{
    changed=true;
    status.textContent=area.value.trim()||"Location not recorded";
    toggle.textContent=area.value.trim()?"Wrong location?":"Type it manually";
  });
  form.dataset.taken=request.date||form.dataset.taken||"";
  if(request.upload){apply("");return;}
  if(request.place&&typeof request.place.then==="function"){
    request.place.then(name=>{if(!changed&&status.isConnected)apply(name);});
  }
}
function toggleArea(button){
  const editor=button.closest(".sighting-location").querySelector(".area-editor");
  const area=editor.querySelector("#area");
  const opening=editor.hidden;
  editor.hidden=!opening;
  button.setAttribute("aria-expanded",String(opening));
  if(opening){button.textContent="Hide options";area.focus();}
  else button.textContent=area.value.trim()?"Wrong location?":"Type it manually";
}
let book = {}, revision = 0, bookReady = true, writing = false;
const guestBook = "dhafra:guest-book";
function guestNotes() {
  book = localRead(guestBook, {});
  revision = 0;
  bookReady = true;
}
async function cloudNotes(user) {
  book = {};
  revision = 0;
  bookReady = false;
  try {
    const {data,error} = await cloud.from("field_books").select("revision,book").eq("user_id",user.id).maybeSingle();
    if(error || account?.id !== user.id) return;
    book = data?.book || {};
    revision = data?.revision || 0;
    bookReady = true;
  } catch { /* Keep existing discoveries usable if the migration is missing. */ }
}
async function storeBook(next) {
  if (!bookReady || writing) throw Error("Notes are unavailable. Reload before trying again.");
  writing = true;
  const owner = account?.id;
  try {
    if (!owner) localStorage.setItem(guestBook, JSON.stringify(next));
    else {
      // A stale tab must never silently replace newer notes.
      const row = {book:next, revision:revision+1};
      const table = cloud.from("field_books");
      const query = revision ? table.update(row).eq("user_id",owner).eq("revision",revision)
                             : table.insert({...row,user_id:owner});
      const {error,data} = await query.select("revision").single();
      if (error || !data || account?.id !== owner) throw Error();
      revision = data.revision;
    }
    book = next;
  } catch {
    throw Error("Not saved. Copy any text, check your connection and reload to get the latest changes.");
  } finally { writing = false; }
}
function fieldEntry(a, capture) {
  const saved=book[a.id]||{};
  const upload=!!capture?.upload;
  const area=upload?"":String(saved.area||"");
  const date=capture?.date||saved.taken||"";
  return `<form class="field-entry" onsubmit="saveEntry(event,'${a.id}')" data-taken="${esc(date)}">
    <section class="sighting-location" aria-label="Sighting location">
      <div class="sighting">
        ${atlasIcon("pin")}
        <div class="sighting-copy">
          <small>${upload?"SIGHTING":"FOUND"}</small>
          <strong id="place-status" role="status">${esc(area||"Location not recorded")}</strong>
          ${date?`<time>${esc(date)}</time>`:""}
          ${upload?`<small class="location-note">Photo uploads don't record where an animal was seen.</small>`:""}
        </div>
      </div>
      <button type="button" class="location-toggle" id="area-toggle" aria-expanded="false" onclick="toggleArea(this)">${area?"Wrong location?":"Type it manually"}</button>
      <div class="area-editor" hidden>
        <label class="area-label" for="area">General area</label>
        <input id="area" name="area" type="text" maxlength="100" value="${esc(area)}" placeholder="e.g. Wadi Shawka, Ras Al Khaimah" autocomplete="off">
      </div>
      <small class="location-help">Only a general area is saved, never exact wildlife coordinates.</small>
    </section>
    <section class="journal-fields" aria-label="Field journal">
      <label for="note">Field journal</label>
      <textarea id="note" name="note" rows="4" maxlength="800" placeholder="What did you notice about its behaviour?">${esc(saved.note||"")}</textarea>
      <small>Leave out exact locations and personal details.</small>
    </section>
    <button class="btn" ${bookReady?'':'disabled'}>Save entry</button>
    <output role="status">${bookReady?'':'Notes unavailable. Check the database setup and reload.'}</output></form>`;
}
async function saveEntry(event,id) {
  event.preventDefault();
  const form=event.currentTarget, values=new FormData(form), area=values.get("area");
  if (!S.f.includes(id) || String(area||"").trim().length>100) return;
  const out=form.querySelector("output"), btn=form.querySelector(".btn");
  btn.disabled=true;
  btn.textContent="Saving...";
  out.textContent="Savingâ€¦";
  try {
    const before=currentJourney();
    const entry={taken:form.dataset?.taken||book[id]?.taken||"",area:String(area||"").trim(),note:values.get("note").trim(),edited:new Date().toISOString()};
    await storeBook({...book,[id]:entry});
    if(form.isConnected) { celebrate(before); confirmChange(account?"Entry saved to account":"Entry saved on this device"); }
    out.textContent=account?"Saved to your account":"Saved on this device";
  } catch(e) { out.textContent=e.message; }
  finally { btn.disabled=false; btn.textContent="Save entry"; }
}
function journalPage(index) {
  document.querySelectorAll(".book-switch button").forEach((btn,i)=>btn.setAttribute("aria-pressed",String(i===index)));
  document.querySelectorAll(".book-page").forEach((panel,i)=>panel.hidden=i!==index);
}
function profileHTML() {
  const found=A.filter(a=>S.f.includes(a.id));
  const avatar=found.find(a=>a.id===book.avatar);
  const entries=A.filter(a=>book[a.id]?.note || book[a.id]?.area)
    .sort((a,b)=>String(book[b.id].edited).localeCompare(String(book[a.id].edited)));
  const {xp,level,quests}=progressFor(found);
  const face=a=>a?orb(a):atlasIcon("paw");
  return `<article class="passport">
    <header><h1>My field journal</h1>${account?'<button type="button" class="logout-action" onclick="logOut()">Log out</button>':'<p>Guest &middot; Saved on this device</p>'}</header>
    <section class="ranger">
      <div class="horizon" aria-hidden="true"><i></i><i></i><i></i></div>
      <div class="identity">
        <button class="portrait" id="portrait" aria-label="Choose profile animal: ${avatar?esc(avatar.n):'Paw print'}" aria-expanded="false" aria-controls="portraits" onclick="togglePicker(this)">${face(avatar)}<span>+</span></button>
        <div><small>Al Dhafra</small><h2>Level ${level}</h2></div>
      </div>
      <div class="meter"><strong>${xp} XP</strong><span>${level===10?'Highest level':(25-xp%25)+' XP to level '+(level+1)}</span></div>
      <progress aria-label="Level progress" max="25" value="${level===10?25:xp%25}"></progress>
    </section>
    <section id="portraits" hidden><h2>Choose your animal</h2>
      ${found.length?`<div class="faces">${[null,...found].map(a=>`<button value="${a?.id||''}" aria-pressed="${(avatar||null)===a}" onclick="changeAvatar(this)" ${bookReady?'':'disabled'}>${face(a)}${a?esc(a.n):'Paw print'}</button>`).join('')}</div>`:'<p>Discover your first animal to unlock its portrait.</p>'}
    </section>
    <div class="totals">${[[found.length,'Species'],[entries.length,'Notes'],[quests.filter(([,n,t])=>n>=t).length,'Badges']].map(([n,t])=>`<span><b>${n}</b> ${t}</span>`).join('')}</div>
    <output id="profile-status" role="status">${bookReady?'':'Journal unavailable. Check the database setup and reload.'}</output>
    <div class="book-switch" role="group" aria-label="Field journal sections">
    ${["Notes","Quests","Volunteer"].map((label,i)=>`<button aria-pressed="${!i}" onclick="journalPage(${i})">${atlasIcon(["book","shield","leaf"][i])}${label}</button>`).join('')}</div>
    <section class="log book-page"><h2>Field notes</h2>
    ${fieldPassport(entries)}
    <button class="browse" onclick="show('dex')">Browse Familiars</button></section>
    ${journey(found)}
  </article>`;
}
function fieldPassport(entries) {
  const sheets=entries.map(a=>{
    const e=book[a.id], visible=S.f.includes(a.id);
    return `<article class="folio" hidden>
      <div class="folio-top"><time>${e.taken?"Photographed "+esc(e.taken):"Edited "+esc(String(e.edited||"").slice(0,10))}</time>
      ${visible?`<span class="seal">${atlasIcon(a.h[0][1].toLowerCase())}${esc(a.h[0][1])}</span>`:""}</div>
      ${visible?`<button class="species-link" onclick="bio('${a.id}',false,true)">${orb(a)}<span>${esc(a.n)}<em>${esc(a.s||"")}</em></span></button>`:"Archived entry"}
      <div class="folio-place">${atlasIcon("pin")} ${esc(e.area||"Area not recorded")}</div>
      <p>${esc(e.note||"No written observation.")}</p>
      <button class="erase" onclick="eraseNote(this,'${a.id}')">Delete entry</button></article>`;
  });
  return `<div class="notebook" data-page="0" onkeydown="bookKey(event)" ontouchstart="startLeaf(event)" ontouchend="endLeaf(event)">
    <div class="binding">
    <button class="folio forest-cover" onclick="${entries.length?"turnLeaf(this,1)":"show('dex')"}">
      <span>AL DHAFRA</span><b>Wildlife passport</b>
      <span class="crest">${atlasIcon("desert")}${atlasIcon("sea")}</span>
      <span>${entries.length?"Open journal &rarr;":"Find your first animal &rarr;"}</span>
    </button>${sheets.join("")}</div>
    ${entries.length?`<div class="page-tools"><button disabled onclick="turnLeaf(this,-1)" aria-label="Previous page">${atlasIcon("back")}</button>
      <span aria-live="polite">Cover &middot; ${entries.length} ${entries.length===1?"entry":"entries"}</span>
      <button onclick="turnLeaf(this,1)" aria-label="Next page">${atlasIcon("back")}</button></div>`:
      "<p>Open a discovered animal in Familiars to record your first observation.</p>"}
    </div>`;
}
function turnLeaf(el,delta) {
  const root=el.closest(".notebook"), pages=root.querySelectorAll(".folio");
  const current=Number(root.dataset.page), next=current+delta;
  if(next<0 || next>=pages.length) return;
  const tools=root.querySelector(".page-tools");
  const old=pages[current], page=pages[next];
  const focused=root.contains(document.activeElement);
  root.dataset.page=next;
  old.hidden=true;
  page.hidden=false;
  tools.firstElementChild.disabled=next===0;
  tools.lastElementChild.disabled=next===pages.length-1;
  tools.querySelector("span").textContent=next?"Page "+next+" of "+(pages.length-1):"Cover";
  if(focused && (old.contains(document.activeElement)||document.activeElement.disabled||document.activeElement===document.body))
    (tools.lastElementChild.disabled?tools.firstElementChild:tools.lastElementChild).focus({preventScroll:true});
  if(!matchMedia("(prefers-reduced-motion: reduce)").matches){
    page.getAnimations().forEach(a=>a.cancel());
    page.animate([{transform:"rotateY("+(-delta*85)+"deg)",filter:"brightness(.72)"},{transform:"rotateY(0deg)",filter:"brightness(1)"}],
      {duration:420,easing:"cubic-bezier(.2,.75,.25,1)"});
  }
}
function bookKey(e) {
  if(["ArrowLeft","ArrowRight"].includes(e.key)){e.preventDefault();turnLeaf(e.currentTarget,e.key==="ArrowRight"?1:-1);}
}
function startLeaf(e) { e.currentTarget.startTouch=e.touches.length===1?e.touches[0]:null; }
function endLeaf(e) {
  const start=e.currentTarget.startTouch, end=e.changedTouches[0];
  if(!start||!end)return;
  const dx=end.clientX-start.clientX;
  if(Math.abs(dx)>55 && Math.abs(dx)>2*Math.abs(end.clientY-start.clientY)){
    if(e.cancelable)e.preventDefault();
    turnLeaf(e.currentTarget,dx<0?1:-1);
  }
}
function togglePicker(button) {
  const panel=$("#portraits");
  panel.hidden=!panel.hidden;
  button.setAttribute("aria-expanded",String(!panel.hidden));
  if(!panel.hidden) panel.querySelector("button[aria-pressed=true]")?.focus();
}
async function changeAvatar(select) {
  if(select.value && !S.f.includes(select.value)) return;
  select.disabled=true;
  try {
    await storeBook({...book,avatar:select.value});
    if(select.isConnected) { show("profile"); $("#portrait").focus(); confirmChange("Profile picture saved"); }
  } catch(e) {

    select.disabled=false;
    if(select.isConnected) $("#profile-status").textContent=e.message;
  }
}
async function eraseNote(button,id) {
  if(!confirm("Delete this journal entry and its location? Your discovery will stay.")) return;
  const next={...book}; delete next[id];
  button.disabled=true;
  try { await storeBook(next); if(button.isConnected) { show("profile"); confirmChange("Entry deleted"); } }
  catch(e) { button.disabled=false; if(button.isConnected) $("#profile-status").textContent=e.message; }
}

const programmes = [
  [
    "Green Citizens",
    "https://www.ead.gov.ae/en/Join-the-Movement/Communities/Volunteer-with-Us/Green-Citizen",
    "Find ways to volunteer for local conservation projects.",
    "participation"
  ],
  [
    "Sahim",
    "https://www.ead.gov.ae/en/Join-the-Movement/Communities/Sahim",
    "Explore how to contribute your wildlife observations to citizen science.",
    "participation"
  ],
  [
    "Murshed Youth Rangers",
    "https://www.ead.gov.ae/en/Join-the-Movement/Communities/Volunteer-with-Us/Murshed",
    "A youth programme that helps young people aged 14â€“17 learn about wildlife and environmental conservation. Places are selected through eligible schools and programmes.",
    "participation"
  ],
  [
    "Emirates Nature-WWF",
    "https://connectwithnature.ae/",
    "Explore nature activities, citizen-science projects, conservation events and other ways to support the UAE's environment.",
    "participation"
  ],
  [
    "Wildlife Rescue",
    "https://thenationalaquarium.ae/wildlife-rescue/",
    "Help protect wildlife by reporting injured animals or environmental emergencies in Abu Dhabi. Call 800 500 or 054 177 0543.",
    "report"
  ]
];
const lessons=[
  ["Your photo is blurry. What now?",["Step closer","Crop the photo you already took"],1,"Cropping preserves the animalâ€™s space."],
  ["What belongs in a public sighting report?",["A general region","The exact nest location"],0,"A broad region keeps sensitive sites private."],
  ["The camera identifies a species. Is that proof?",["Yes, always","No, check field marks too"],1,"The model can confuse similar animals."]
];
function progressFor(found) {
  const notes=found.filter(a=>book[a.id]?.note).length;
  const quests=[
    ["First sighting",found.length,1],["Field writer",notes,3],
    ["Habitat explorer",new Set(found.flatMap(a=>a.h.map(h=>h[1]))).size,3],
    ["Wildlife steward",lessons.filter((_,i)=>book["lesson"+i]).length,3]
  ];
  const xp=found.length*10 + programmes.filter((_,i)=>book["programme"+i]).length*25 +
    quests.filter(([,n,target])=>n>=target).length*10;
  return {xp,level:Math.min(10,1+Math.floor(xp/25)),quests};
}
function journey(found) {
  const {quests}=progressFor(found);
  const tasks=["Discover one species","Write about three species","Discover three habitats","Answer all three questions"];
  return `<section class="journey book-page" hidden>
    <h2>Field badges</h2><p>Earn 10 XP per species and 10 XP per badge.</p>
    <div class="stamps">${quests.map(([name,n,target],i)=>`<div class="stamp ${n>=target?'earned':''}">
      <span>${atlasIcon(["scan","book","desert","shield"][i])}</span>
      <div><b>${name}</b><small>${tasks[i]}</small></div>
      <strong>${n>=target?'Earned':n+' / '+target}</strong></div>`).join('')}</div>
    <h2>Wildlife quiz</h2>
    ${lessons.map(([q,answers,correct,why],i)=>`<details id="lesson${i}"><summary>${esc(q)}</summary>
      ${book['lesson'+i]?'Complete. '+esc(why):answers.map((label,j)=>`<button onclick="answerLesson(this,${i},${j})">${esc(label)}</button>`).join('')}<output role="status"></output></details>`).join('')}
  </section><section class="journey book-page" hidden>
    <h2>Volunteer programmes</h2><p>Self-reported participation Â· 25 XP per programme</p>
    ${programmes.map(([title,url],i)=>`<article class="programme">
      <header>${atlasIcon(i?'book':'leaf')}<h3>${title}</h3></header>
      <p>${i?'Explore how to contribute your wildlife observations to citizen science.':'Find ways to volunteer for local conservation projects.'}</p>
      <a href="${url}" target="_blank" rel="noopener noreferrer">Visit programme &#8599;</a>
      <label><input type="checkbox" onchange="recordParticipation(this,${i})" ${book['programme'+i]?'checked':''}> I participated</label></article>`).join('')}
  </section>`;
}
function currentJourney() {
  return progressFor(A.filter(a=>S.f.includes(a.id)));
}
function celebrate(before) {
  const {xp,level,quests}=currentJourney();
  if(xp<=before.xp) return;
  const earned=quests.filter(([,n,t],i)=>n>=t && before.quests[i][1]<t);
  const title=level>before.level?'Level '+level+' reached':earned.length?'Badge earned':'Discovery saved';
  const names=earned.map(([name])=>name).join(' ï¿½ ');
  modal(`<div class="award"><span>${atlasIcon(earned.length?'shield':'paw')}</span>
    <h2>${title}</h2>${names?'<p>'+names+'</p>':''}<strong>+${xp-before.xp} XP</strong>
    <progress aria-label="Level progress" max="25" value="${level===10?25:xp%25}"></progress>
    <small>${level===10?'Highest level reached':(25-xp%25)+' XP to level '+(level+1)}</small></div>`,"Continue");
}
async function updateJourney(control,key,value) {
  const before=currentJourney();
  control.disabled=true;
  try {
    await storeBook({...book,[key]:value});
    if(!control.isConnected) return;
    const offset=$("#scr").scrollTop;
    show("profile");
    const lesson=key.startsWith("lesson");
    journalPage(lesson?1:2);
    if(lesson) {
      const panel=$("#"+key);
      panel.open=true;
      panel.querySelector("summary").focus({preventScroll:true});
    } else document.querySelectorAll(".programme input")[Number(key.slice(-1))].focus({preventScroll:true});
    $("#scr").scrollTop=offset;
    celebrate(before);
    confirmChange(lesson?"Quiz progress saved":value?"Participation recorded":"Participation removed");
  } catch(e) {
    control.disabled=false;
    if(control.type==="checkbox") control.checked=!value;
    if(control.isConnected) modal("<p>"+esc(e.message)+"</p>","Close");
  }
}
function recordParticipation(input,i) { return updateJourney(input,"programme"+i,input.checked); }
function answerLesson(button,i,j) {
  if(j!==lessons[i][2]) {
    button.parentElement.querySelector("output").textContent="Try again. "+lessons[i][3];
    return;
  }
  return updateJourney(button,"lesson"+i,true);
}
