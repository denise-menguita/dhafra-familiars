// Only coarse, player-chosen areas. Never infer the sighting from the device or photo.
const areas = ["Liwa", "Madinat Zayed", "Ghayathi", "Ruwais", "Al Mirfa", "Al Sila", "Dalma Island", "Sir Bani Yas Island", "Other Al Dhafra coast", "Other Al Dhafra desert", "Offshore waters", "Outside Al Dhafra"];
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
function fieldEntry(a) {
  const area = book[a.id]?.area;
  return `<form class="field-entry" onsubmit="saveEntry(event,'${a.id}')">
    <label for="area">${atlasIcon('pin')} Where did you see it?</label>
    <select id="area" name="area"><option value="">Not recorded</option>${areas.map(x=>`<option ${x===area?'selected':''}>${esc(x)}</option>`).join('')}</select>
    <small>Optional. Choose a general area, not an exact wildlife location.</small>
    <label for="note">Field journal</label>
    <textarea id="note" name="note" rows="4" maxlength="800" placeholder="What did you notice about its behaviour?">${esc(book[a.id]?.note || "")}</textarea>
    <small>Leave out exact locations and personal details.</small>
    <button class="btn" ${bookReady?'':'disabled'}>Save entry</button>
    <output role="status">${bookReady?'':'Notes unavailable. Check the database setup and reload.'}</output></form>`;
}
async function saveEntry(event,id) {
  event.preventDefault();
  const form=event.currentTarget, values=new FormData(form), area=values.get("area");
  if (!S.f.includes(id) || (area && !areas.includes(area))) return;
  const out=form.querySelector("output"), btn=form.querySelector("button");
  btn.disabled=true;
  out.textContent="Saving…";
  try {
    const entry={area,note:values.get("note").trim(),edited:new Date().toISOString()};
    await storeBook({...book,[id]:entry});
    out.textContent=account?"Saved to your account":"Saved on this device";
  } catch(e) { out.textContent=e.message; }
  finally { btn.disabled=false; }
}
function profileHTML() {
  const found=A.filter(a=>S.f.includes(a.id));
  const avatar=found.find(a=>a.id===book.avatar);
  const entries=A.filter(a=>book[a.id]?.note || book[a.id]?.area)
    .sort((a,b)=>String(book[b.id].edited).localeCompare(String(book[a.id].edited)));
  return `<article class="passport">
    <header><span class="portrait" aria-hidden="true">${avatar?avatar.e:atlasIcon('paw')}</span>
    <div><h1>My field journal</h1><p>${account?'Private to your account':'Guest · Saved on this device'}</p></div></header>
    ${found.length?`<label class="avatar-choice">Profile animal<select onchange="changeAvatar(this)" ${bookReady?'':'disabled'}><option value="">Paw print</option>${found.map(a=>`<option value="${a.id}" ${avatar===a?'selected':''}>${esc(a.n)}</option>`).join('')}</select></label>`:'<p>Discover an animal to choose it as your profile picture.</p>'}
    <output id="profile-status" role="status">${bookReady?'':'Journal unavailable. Check the database setup and reload.'}</output>
    <section class="log"><h2>Field notes <span>${entries.length}</span></h2>
    ${entries.map(a=>{
      const e=book[a.id], unlocked=S.f.includes(a.id);
      return `<div class="log-line"><div>${unlocked?`<button onclick="bio('${a.id}',false,true)">${esc(a.n)} ${atlasIcon('back')}</button>`:'Archived entry'}
        <small>${esc(e.area||'Area not recorded')} · Edited ${esc(String(e.edited||'').slice(0,10))}</small></div>
        <p>${esc(e.note||'')}</p><button class="erase" onclick="eraseNote(this,'${a.id}')">Delete entry</button></div>`;
    }).join('') || '<p>Open a discovered animal in Familiars to record your first observation.</p>'}
    <button class="browse" onclick="show('dex')">Browse Familiars</button></section>
  </article>`;
}
async function changeAvatar(select) {
  if(select.value && !S.f.includes(select.value)) return;
  select.disabled=true;
  try {
    await storeBook({...book,avatar:select.value});
    if(select.isConnected) show("profile");
  } catch(e) {
    select.value=book.avatar||"";
    select.disabled=false;
    if(select.isConnected) $("#profile-status").textContent=e.message;
  }
}
async function eraseNote(button,id) {
  if(!confirm("Delete this journal entry and its location? Your discovery will stay.")) return;
  const next={...book}; delete next[id];
  button.disabled=true;
  try { await storeBook(next); if(button.isConnected) show("profile"); }
  catch(e) { button.disabled=false; if(button.isConnected) $("#profile-status").textContent=e.message; }
}
