// Use a fresh random capture handle per document. Session storage survives
// worker suspension and contains only tab/document IDs and random handles.
const allowed = new Set(["https://www.youtube.com","https://music.youtube.com"]);
const actions = new Set(["state","play","pause","next","previous"]);
async function forward(m, sender) {
  if (!sender.tab || sender.frameId !== 0 || !/^split-[0-9a-f-]{36}$/.test(m.token)) return;
  const origin = new URL(sender.url);
  if (allowed.has(origin.origin) && m.action === "register") {
    await chrome.storage.session.set({[String(sender.tab.id)]:{
      token:m.token, doc:sender.documentId
    }});
    return {ok:true};
  }
  if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1" ||
      origin.pathname !== "/" || !actions.has(m.action)) return;
  const records = await chrome.storage.session.get(null);
  const target = Object.entries(records).find(([,r])=>r.token===m.token);
  if (!target) return {error:"Refresh the source tab and share it again."};
  const [id,record] = target;
  return chrome.tabs.sendMessage(Number(id),m,{documentId:record.doc});
}
chrome.tabs.onRemoved.addListener(id=>chrome.storage.session.remove(String(id)));
chrome.runtime.onMessage.addListener((m,sender,respond)=>{
  forward(m,sender).then(respond,()=>respond({error:"Source unavailable. Refresh it and share again."}));
  return true;
});
