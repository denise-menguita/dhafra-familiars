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
    <button class="btn" ${bookReady?'':'disabled'}>Save location</button>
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
    const entry={area};
    await storeBook({...book,[id]:entry});
    out.textContent=account?"Saved to your account":"Saved on this device";
  } catch(e) { out.textContent=e.message; }
  finally { btn.disabled=false; }
}
