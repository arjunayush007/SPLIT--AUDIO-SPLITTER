"use strict";
// The launch token lives in the URL fragment, which is never sent in HTTP requests.
const ticket = location.hash.slice(1) || sessionStorage.getItem("split");
sessionStorage.setItem("split",ticket);
history.replaceState(null,"","/");
const $ = q => document.querySelector(q);
const headers = {"X-Split":ticket};
function offline() {
  $("#alert").textContent = "Windows connection lost. Reopen SPLIT.exe to reconnect.";
}
async function watch() {
  try {
    const r = await fetch("/watch",{method:"POST", headers});
    if(!r.ok) throw Error();
    const reader = r.body.getReader();
    while(!(await reader.read()).done) {}
    offline();
  } catch { offline(); }
}
watch();

const navigation = [...document.querySelectorAll("nav button")];
const device = $(".device select");
let mode = 0;
navigation.forEach((button,i) => button.onclick = () => {
  mode = i;
  navigation.forEach((b,j) => b.setAttribute("aria-pressed",String(i===j)));
  $("#live").hidden = i!==0;
  $("#native").hidden = i===0;
  $("#wav").hidden = i!==1;
  $("#sessions").hidden = i!==2;
  $("#heading").textContent = i===1 ? "Split local files" : "Windows app volumes";
  $("#sub").textContent = i===1 ? "Play one local WAV file in each ear. Play demo uses the two included voices." :
    "Session changes affect Windows. Use Live tabs for separate controls within a browser.";
  refreshRouting();
  if(i) command(i===2?"refresh":"state");
});

function slider(input,label,op,index) {
  input.oninput = () => {
    label.value = input.value+"%";
    if(op==="gain") command(op,index,input.value,false);
  };
  if(op==="volume") input.onchange = () => command(op,index,input.value,false);
}
const wavCards = ["Left","Right"].map((name,i) => {
  const card = $("template").content.firstElementChild.cloneNode(true);
  $("#wav section").append(card);
  const get = q => card.querySelector(q);
  get("b").textContent = name[0];
  get("h2 span").textContent = name+" ear";
  get(".track").remove();
  get(".release").remove();
  get(".pick").textContent = "Choose WAV";
  const picker=document.createElement("input");
  picker.type="file";
  picker.hidden=true;
  picker.accept=".wav,audio/wav,audio/x-wav";
  picker.setAttribute("aria-label",name+" WAV file");
  card.append(picker);
  get(".pick").setAttribute("aria-label","Choose "+name.toLowerCase()+" WAV");
  get(".pick").onclick=()=>{ picker.value=""; picker.click(); };
  picker.onchange=()=>{
    const file=picker.files[0];
    if(!file) return;
    if(!/\.wav$/i.test(file.name)||file.size<44||file.size>256*1024*1024){
      $("#message").textContent="Choose a valid .wav file up to 256 MB.";
      return;
    }
    $("#message").textContent="Loading "+file.name+"…";
    const query=new URLSearchParams({ear:i?"right":"left",name:file.name});
    queue=queue.then(async()=>{
      const r=await fetch("/wav?"+query,{method:"POST",headers,body:file});
      if(!r.ok) throw Error();
      render(await r.json());
    }).catch(()=>{$("#message").textContent="Could not load file. Reopen SPLIT and try a PCM WAV.";});
  };
  slider(get("input"),get("output"),"gain",i);
  return card;
});
device.onchange = () => command("device",device.selectedIndex);
$("#refresh").onclick = () => command("refresh");

function render(data) {
  $("#browser span").textContent = data.browser || "Browser";
  device.replaceChildren(...data.devices.map(name => new Option(name)));
  device.selectedIndex=data.device;
  device.disabled=$("#refresh").disabled=data.playing;
  wavCards.forEach((card,i)=>{
    card.querySelector(".state").textContent=data.files[i] || "No file selected";
    card.querySelector(".pick").disabled=data.playing;
    const gain=card.querySelector("input[type=range]");
    if(data.gains && !gain.matches(":active,:focus")){
      gain.value=data.gains[i];paintSlider(gain);
      card.querySelector("output").value=gain.value+"%";
    }
  });
  $("#play").textContent=data.playing?"Stop":"Play split";
  $("#play").disabled=data.device<0 || !data.files.every(Boolean);
  $("#play").onclick=()=>command(data.playing?"stop":dual?"pairplay":"play");
  $("#demo").disabled=data.device<0 || data.playing;
  $("#demo").onclick=()=>command(dual?"pairdemo":"demo");
  wavState=data;
  refreshRouting();
  const clock=n=>Math.floor(n/60)+":"+String(Math.floor(n%60)).padStart(2,"0");
  $("#time").textContent=data.playing?clock(data.seconds)+" / "+clock(data.length):"";
  $("#progress").hidden=!data.playing;
  $("#progress").value=data.length?Math.min(1,data.seconds/data.length):0;
  $("#message").textContent=data.message;
  $("#notice").textContent=data.notice;
  $("#apps").replaceChildren(...data.apps.map((app,i)=>{
    const row=document.createElement("article");
    row.className="session";
    row.innerHTML='<span></span><input type="range" min="0" max="100"><output></output><button></button>';
    const [label,input,level,mute]=row.children;
    label.textContent=app.name;
    input.value=app.level;
    paintSlider(input);
    label.prepend(glyph("volume"));
    input.setAttribute("aria-label",app.name+" volume");
    level.value=app.level+"%";
    slider(input,level,"volume",i);
    mute.textContent=app.mute;
    mute.onclick=()=>command("mute",i);
    return row;
  }));
  clearTimeout(render.timer);
  if(data.playing) render.timer=setTimeout(()=>command("state"),350);
}

// Keep controls in order, including quick slider movements.
let queue=Promise.resolve();
function command(op,i=0,v=0,paint=true) {
  queue=queue.then(async()=>{
    const params=new URLSearchParams({op,i,v});
    if(op==="pairplay"||op==="pairdemo"){
      params.set("a",outputs[0].value);params.set("b",outputs[1].value);
    }
    const r=await fetch("/control?"+params,{method:"POST",headers});
    if(!r.ok) throw Error();
    const state=await r.json();
    if(paint) render(state);
    else $("#notice").textContent=state.notice;
  }).catch(offline);
  return queue;
}
command("state");
window.addEventListener("pagehide", () => {
  fetch("/control?op=stop",{method:"POST",headers,keepalive:true}).catch(()=>{});
});
$("#browser").onclick = async () => {
  if (sides.some(side => side.stream) || $("#play").textContent === "Stop") {
    $("#alert").textContent = "Pause your sources, release both tabs and stop WAV playback before switching.";
    return;
  }
  $("#alert").textContent = "";
  await command("choose",0,0,false);
};

// Tab capture carries audio in one direction. The extension carries player
// commands in the other. Never guess which tab to control from its title.
const remoteStatus = $("#remote");
function extensionReady() {
  const ready = document.documentElement.dataset.mediaControls === "ready";
  remoteStatus.classList.toggle("ready",ready);
  remoteStatus.textContent = ready ? "Media controls connected" :
    "For playback controls, load SPLIT’s MediaControls extension and reload SPLIT and your YouTube tabs. Audio splitting still works.";
  return ready;
}
const pendingMedia = new Map();
window.addEventListener("message",event=>{
  const m=event.data;
  if(event.source!==window || event.origin!==location.origin || m?.type!=="split-response") return;
  pendingMedia.get(m.id)?.(m.result);
});
function mediaRequest(token,action) {
  return new Promise(resolve=>{
    const id=crypto.randomUUID();
    const timer=setTimeout(()=>finish({error:"Player unavailable. Refresh your source tab."}),3500);
    function finish(value) {
      clearTimeout(timer);
      pendingMedia.delete(id);
      resolve(value || {error:"Player disconnected."});
    }
    pendingMedia.set(id,finish);
    window.postMessage({type:"split-request",token,id,action},location.origin);
  });
}
function captureId(s) {
  return s.stream?.getVideoTracks()[0]?.getCaptureHandle?.()?.handle || "";
}
function addTransport(s) {
  const group=document.createElement("div");
  group.className="transport";
  const feedback=document.createElement("p");
  feedback.className="feedback";
  feedback.setAttribute("role","status");
  s.pick.before(group,feedback);
  const ear=s.index===0 ? "left" : "right";
  let last="", paused=false, busy=false;
  function button(text,action) {
    const b=document.createElement("button");
    b.append(glyph(action==="toggle"?"play":action));
    b.title=text;
    b.setAttribute("aria-label",text+" on "+ear);
    b.onclick=()=>update(action==="toggle"?(paused?"play":"pause"):action);
    group.append(b);
    return b;
  }
  const prev=button("Previous","previous"), toggle=button("Play","toggle"), next=button("Next","next");
  toggle.classList.add("toggle");
  function disable() { prev.disabled=toggle.disabled=next.disabled=true; }
  async function update(action="state") {
    const token=captureId(s);
    s.pick.closest("article").classList.toggle("linked",!!s.stream);
    group.hidden=feedback.hidden=!s.stream;
    if(!s.stream) { last=""; disable(); return; }
    if(!/^split-[0-9a-f-]{36}$/.test(token)) {
      disable();
      feedback.textContent="Refresh a YouTube or YouTube Music tab with the extension enabled, then share it again.";
      last="";
      return;
    }
    if(action!=="state" && token!==last) return;
    if(busy) return;
    busy=true;
    last=token;
    if(action!=="state") disable();
    const result=await mediaRequest(token,action);
    busy=false;
    if(token!==captureId(s)) return;
    if(result.error) {
      feedback.textContent=result.error;
      disable();
      return;
    }
    paused=result.paused;
    toggle.title=paused?"Play":"Pause";
    toggle.replaceChildren(glyph(paused?"play":"pause"));
    toggle.setAttribute("aria-label",toggle.title+" on "+(dual?"headphones "+(s.index?"B":"A"):(s.index?"right":"left")));
    toggle.disabled=false;
    next.disabled=!result.next;
    prev.disabled=!result.previous;
    if(s.state.textContent!==(result.title||"Connected")) s.state.textContent=result.title || "Connected";
    s.state.title=s.state.textContent;
    const message=paused?"Paused":"Playing";
    if(feedback.textContent!==message) feedback.textContent=message;
  }
  s.syncPlayer=()=>update();
  update();
}
// Inline icons and local vector artwork keep the mixer usable offline.
const icons = {
  quiet:'M3 9h4l5-4v14l-5-4H3zM16 9l6 6m0-6-6 6',
  swap:'M3 7h18l-4-4M21 17H3l4 4',
  compact:'M3 8V3h5m8 0h5v5M3 16v5h5m8 0h5v-5M8 12h8',
  tabs:'M3 5a2 2 0 012-2h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2z M3 9h18 M7 6h.1 M10 6h.1',
  wav:'M3 10v4 M7.5 6v12 M12 3v18 M16.5 7v10 M21 10v4',
  mixer:'M5 3v5m0 5v8M12 3v10m0 5v3M19 3v3m0 5v10 M2.5 8h5v5h-5zM9.5 13h5v5h-5zM16.5 6h5v5h-5z',
  globe:'M22 12a10 10 0 11-20 0 10 10 0 0120 0 M2 12h20 M12 2C6 8 6 16 12 22C18 16 18 8 12 2',
  down:'M6 9l6 6 6-6',plus:'M12 5v14M5 12h14',
  unlink:'M9 15l-2 2m-2-6L4 12a5 5 0 007 7l2-2m6-4 1-1a5 5 0 00-7-7l-2 2 M3 3l18 18',
  info:'M22 12a10 10 0 11-20 0 10 10 0 0120 0M12 11v5M12 7.5v.1',
  help:'M22 12a10 10 0 11-20 0 10 10 0 0120 0M9 9a3 3 0 016 0c0 2-3 2-3 4M12 16.5v.1',
  lock:'M5 10h14v11H5z M8 10V7a4 4 0 018 0v3M12 15v2',
  volume:'M3 9h4l5-4v14l-5-4H3zM16 8a6 6 0 010 8M19 5a10 10 0 010 14',
  refresh:'M20 10a8 8 0 10-1 7M20 4v6h-6',
  play:'M6 3L21 12 6 21Z',pause:'M5 4h5v16H5zM14 4h5v16h-5z',
  previous:'M4 4h3v16H4zM20 4L7 12l13 8Z',next:'M17 4h3v16h-3zM4 4l13 8-13 8Z'
};
function glyph(key) {
  const node=document.createElementNS("http://www.w3.org/2000/svg","svg");
  node.setAttribute("viewBox","0 0 24 24");
  node.setAttribute("class","icon");
  node.setAttribute("aria-hidden","true");
  node.innerHTML='<path d="'+icons[key]+'"/>';
  return node;
}
function earbud(n){
  return `<svg class="art" viewBox="0 0 360 184" aria-hidden="true">
  <defs>
    <linearGradient id="shell" x1="0" y1="0" x2=".7" y2="1">
      <stop stop-color="#aaaeb6"/><stop offset=".18" stop-color="#585a64"/><stop offset=".5" stop-color="#25262e"/><stop offset=".8" stop-color="#111116"/><stop offset="1" stop-color="#41424a"/>
    </linearGradient>
    <linearGradient id="stem">
      <stop stop-color="#17181e"/><stop offset=".09" stop-color="#575860"/><stop offset=".26" stop-color="#35363e"/><stop offset=".75" stop-color="#111116"/><stop offset=".94" stop-color="#272831"/><stop offset="1" stop-color="#65666e"/>
    </linearGradient>
    <linearGradient id="rim" x1="0" y1="0" x2=".9" y2=".8">
      <stop stop-color="#fff" stop-opacity=".95"/><stop offset=".3" stop-color="currentColor"/><stop offset=".65" stop-color="currentColor" stop-opacity=".13"/><stop offset="1" stop-color="currentColor" stop-opacity=".86"/>
    </linearGradient>
    <radialGradient id="face" cx=".3" cy=".17" r=".88">
      <stop stop-color="#4b4c56"/><stop offset=".72" stop-color="#25262f"/><stop offset="1" stop-color="#16171c"/>
    </radialGradient>
    <radialGradient id="shade"><stop stop-opacity=".58"/><stop offset="1" stop-opacity="0"/></radialGradient>
  </defs>
  <g fill="none" stroke="currentColor" stroke-width=".8">
   <circle cx="180" cy="91" r="79" opacity=".13"/><circle cx="180" cy="91" r="68" opacity=".20" stroke-dasharray="1 5"/>
   <path d="M93 91h12m150 0h12M180 7v8m0 152v8" opacity=".46"/>
  </g>
  <ellipse fill="url(#shade)" cx="169" cy="168" rx="58" ry="7"/>
  <g transform="rotate(25 177 88)">
   <rect x="202" y="55" width="24" height="33" rx="6" fill="url(#stem)"/>
   <path d="M224 49Q240 48 244 63V80Q241 95 224 94C211 94 211 49 224 49" fill="url(#shell)" stroke="#55565e" stroke-width=".6"/>
   <ellipse cx="240" cy="71" rx="5" ry="14" fill="#101116" stroke="#53545a"/>
   <path d="M143 73Q143 26 184 27C223 29 236 84 204 104Q188 113 169 106Z" fill="url(#shell)" stroke="url(#rim)"/>
   <rect x="154" y="70" width="31" height="96" rx="13" fill="url(#stem)" stroke="url(#rim)" stroke-width=".8"/>
   <path d="M155 153Q169 159 184 153" stroke="currentColor" stroke-width="1.6" fill="none"/>
   <rect x="166" y="142" width="7" height="3" rx="1.5" fill="#050507"/>
   <ellipse cx="165" cy="68" rx="37" ry="42" fill="url(#shell)" stroke="url(#rim)" stroke-width="1.1"/>
   <ellipse cx="163" cy="68" rx="32" ry="36" fill="#0e0f12" stroke="url(#rim)" stroke-width="1.7"/>
   <ellipse cx="163" cy="68" rx="29" ry="33" fill="url(#face)"/>
   <path d="M151 65v7m6-13v19m6-24v29m6-23v17m6-12v7" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"/>
   <circle cx="170" cy="118" r="2.3" fill="currentColor"/>
   <circle cx="170" cy="118" r="5" fill="currentColor" opacity=".12"/>
  </g></svg>`.replace(/(id="|url\(#)(shell|rim|stem|face|shade)/g,"$1$2"+n);
}
document.querySelectorAll("[data-icon]").forEach(el=>el.prepend(glyph(el.dataset.icon)));
$("#browser").prepend(glyph("globe"));
$("#browser").append(glyph("down"));
$("#info").prepend(glyph("info"));
const paintSlider=input=>input.style.setProperty("--fill",input.value+"%");
document.addEventListener("input",e=>{if(e.target.type==="range")paintSlider(e.target);});
document.querySelectorAll("section article").forEach((card,n)=>{
  card.querySelector(".visual").insertAdjacentHTML("beforeend",earbud(n));
  card.querySelector(".volume").prepend(glyph("volume"));
  card.querySelector(".pick").prepend(glyph(n<2?"plus":"wav"));
  card.querySelector("input").setAttribute("aria-label",(n%2?"Right":"Left")+" volume");
});

sides.forEach(addTransport);
extensionReady();
new MutationObserver(extensionReady).observe(document.documentElement,{attributes:true,attributeFilter:["data-media-controls"]});
setInterval(()=>{for(const s of sides) if(s.stream && !document.hidden) s.syncPlayer();},1300);





// Two headphones: one independent stereo path per listener.
const outputs=[...document.querySelectorAll(".outputs select")];
const hint=$("#routeStatus");
let wavState, loadingOutputs=false, listError="", worklet;
function distinct(){
  return outputs.every(el=>el.value) && outputs[0].value!==outputs[1].value;
}
function listener(index){return index?"B":"A";}
function labelCards(){
  for(const s of sides){
    const i=s.index, key=listener(i), ear=i?"Right":"Left";
    const title=dual?"Headphones "+key:ear+" ear";
    for(const card of [s.pick.parentElement,wavCards[i]]){
      card.querySelector("b").textContent=dual?key:ear[0];
      card.querySelector("h2 span").textContent=title;
      card.querySelector("input[type=range]").setAttribute("aria-label",title+" volume");
    }
    const text=dual?"Choose tab "+key:"Choose "+ear.toLowerCase()+" tab";
    s.pick.replaceChildren(glyph("plus"),document.createTextNode(text));
    s.release.setAttribute("aria-label",dual?"Release tab "+key:"Release "+ear.toLowerCase()+" tab");
    wavCards[i].querySelector(".pick").setAttribute("aria-label",dual?"Choose WAV "+key:"Choose "+ear.toLowerCase()+" WAV");
    s.pick.parentElement.querySelectorAll(".transport button").forEach(b=>b.setAttribute("aria-label",b.title+" on "+(dual?"headphones "+key:ear.toLowerCase())));
  }
}
refreshRouting=()=>{
  const sharing=sides.some(s=>s.stream), playing=!!wavState?.playing;
  const locked=playing||sharing||picking;
  $("#swap").hidden=dual;
  $("#swap").disabled=dual||picking||!sharing;
  $("#compact").hidden=mode===2;
  if(!locked && $("#alert").textContent.startsWith("Pause your sources")) $("#alert").textContent="";
  updateMuteLabels();
  $("#routing").hidden=mode===2;
  $(".device").hidden=dual && mode===1;
  $("#lockReason").hidden=!locked;
  $("#ears").disabled=$("#headphones").disabled=locked;
  $("#destinations").hidden=$("#rescan").hidden=!dual;
  $("#rescan").disabled=loadingOutputs || playing || picking;
  for(const s of sides){
    const i=s.index;
    outputs[i].disabled=loadingOutputs || picking || playing || !!s.socket;
    s.pick.disabled=!supported||picking||!!s.stream||(dual&&(!distinct()||loadingOutputs||playing));
    s.retry.hidden=!dual||!s.stream||!!s.socket;
    s.retry.disabled=!distinct()||loadingOutputs;
  }
  if(wavState){
    const blocked=dual?(!distinct()||loadingOutputs||sharing||picking):wavState.device<0;
    $("#play").disabled=!playing&&(blocked||!wavState.files.every(Boolean));
    $("#demo").disabled=playing||blocked;
  }
  if(!dual) return;
  const msg=loadingOutputs?"Checking Windows outputs…":listError||
    (outputs[0].options.length<3?"Connect two separate Windows outputs, then refresh. Speakers can be one of them.":
    !distinct()?"Choose a different output for A and B.":
    mode===1?"Play demo sends the left voice to A and the right voice to B. Start low.":
    "Each listener gets stereo sound. Pause the source tabs before sharing.");
  hint.textContent=msg;
  hint.classList.toggle("warn",!distinct()&&!loadingOutputs);
  if(mode===1) $("#sub").textContent=sharing?"Release live tabs before playing files.":"Play one file per listener. Each output has its own volume.";
};
async function scanOutputs(){
  if(loadingOutputs) return;
  loadingOutputs=true;listError="";refreshRouting();
  try{
    const res=await fetch("/outputs",{method:"POST",headers});
    if(!res.ok) throw Error();
    const list=await res.json();
    outputs.forEach((el,i)=>{
      const before=el.value;
      el.replaceChildren(new Option("Select output "+listener(i),""));
      list.forEach((d,j)=>{
        const suffix=list.filter(x=>x.name===d.name).length>1?" · "+(j+1):"";
        el.add(new Option(d.name+suffix,d.id));
      });
      if(list.some(d=>d.id===before)) el.value=before;
      else if(sides[i].socket) sides[i].failed();
    });
  }catch{listError="Device list unavailable. Restart the installed version of SPLIT.";
    outputs.forEach(el=>el.replaceChildren());}
  finally{loadingOutputs=false;refreshRouting();}
}
function changeMode(pair){
  dual=pair;
  document.body.classList.toggle("dual",dual);
  $("#ears").setAttribute("aria-pressed",String(!dual));
  $("#headphones").setAttribute("aria-pressed",String(dual));
  $("#instructions").textContent=dual?"Assign a tab to each output and enable Share tab audio.":"Choose a different tab for each ear and enable Share tab audio.";
  if(mode===1) $("#sub").textContent="Play one local WAV file in each ear. Play demo uses the two included voices.";
  labelCards();refreshRouting();
  if(dual) scanOutputs();
}
$("#ears").onclick=()=>changeMode(false);
$("#headphones").onclick=()=>changeMode(true);
$("#rescan").onclick=scanOutputs;
outputs.forEach(el=>el.onchange=refreshRouting);
for(const s of sides){
  const warning=document.createElement("p");
  warning.className="failure";warning.setAttribute("role","alert");warning.hidden=true;
  s.retry=document.createElement("button");s.retry.textContent="Reconnect output";s.retry.hidden=true;
  s.pick.after(warning,s.retry);
  s.disconnectOutput=()=>{
    const ws=s.socket;
    s.socket=null;
    if(s.sender){
      s.sender.port.onmessage=null;
      s.sender.port.close();
      s.sender.disconnect();
      try{s.gain?.disconnect(s.sender);}catch{}
      s.sender=null;
    }
    ws?.close();
    warning.hidden=true;
  };
  s.failed=()=>{
    s.disconnectOutput();
    warning.textContent="Output lost. Pause the tab, refresh outputs and reconnect.";
    warning.hidden=false;
    refreshRouting();
  };
  s.connectOutput=async()=>{
    const stream=s.stream;
    if(!dual||!stream||!distinct()||s.socket) return;
    const ws=s.socket=new WebSocket("ws://"+location.host+"/speaker");
    refreshRouting();
    const fail=()=>{if(s.socket===ws)s.failed();};
    ws.onclose=fail;
    ws.onopen=()=>ws.send(JSON.stringify({ticket,id:outputs[s.index].value,rate:context.sampleRate}));
    ws.onmessage=async event=>{
      if(event.data!=="ready"||s.socket!==ws) return;
      try{
        worklet ||= context.audioWorklet.addModule("/stereo.js");
        await worklet;
        if(s.socket!==ws||s.stream!==stream) return;
        const sender=s.sender=new AudioWorkletNode(context,"stereo-sender",{channelCount:2,channelCountMode:"explicit"});
        sender.onprocessorerror=fail;
        sender.port.onmessage=({data})=>{
          if(ws.readyState===1 && ws.bufferedAmount<24576) ws.send(data.buffer);
          sender.port.postMessage(1);
        };
        s.gain.connect(sender);
        sender.connect(context.destination); // worklet's browser output is always zero
        warning.hidden=true;
      }catch{worklet=null;fail();}
    };
  };
  s.retry.onclick=()=>s.connectOutput();
}

// Live shortcuts are local to this window. Mute preserves the slider values
// and a global mute never clears a listener's individual mute.
for(const side of sides) {
  const btn=side.mute=document.createElement("button");
  btn.type="button";
  btn.className="mute";
  side.pick.parentElement.querySelector("output").before(btn);
  btn.onclick=event=>{
    event.preventDefault();
    side.muted=!side.muted;
    setLiveLevel(side);
    updateMuteLabels();
  };
}
function updateMuteLabels(){
  const master=$("#quiet");
  master.setAttribute("aria-pressed",String(quiet));
  master.querySelector("span").textContent=quiet?"Unmute both":"Mute both";
  master.title=(quiet?"Restore both live sources":"Mute both live sources")+" (M)";
  for(const side of sides){
    const name=dual?"headphones "+listener(side.index):(side.index?"right":"left")+" ear";
    const label=side.muted?"Unmute":"Mute";
    side.mute.setAttribute("aria-pressed",String(!!side.muted));
    side.mute.setAttribute("aria-label",label+" "+name);
    side.mute.title=label+" "+name+" ("+(side.index+1)+")";
    side.mute.replaceChildren(glyph(side.muted?"quiet":"volume"),document.createTextNode(label));
    side.mute.disabled=quiet;
  }
}
$("#quiet").onclick=()=>{
  quiet=!quiet;
  sides.forEach(setLiveLevel);
  updateMuteLabels();
};
$("#compact").onclick=()=>{
  const compact=document.body.classList.toggle("compact");
  $("#compact").setAttribute("aria-pressed",String(compact));
  $("#compact").replaceChildren(glyph("compact"),document.createTextNode(compact?"Full view":"Compact"));
};
$("#swap").onclick=()=>{
  if(dual||picking||!sides.some(s=>s.stream)) return;
  // Keep the source, meter, transport, gain and mute together. Only change
  // the merger input and move the entire card to its new physical side.
  sides.reverse();
  const container=$("#live section");
  for(const [index,s] of sides.entries()){
    if(s.gain){
      s.gain.disconnect(merger,0,s.index);
      s.gain.connect(merger,0,index);
    }
    s.index=index;
    container.append(s.pick.closest("article"));
  }
  labelCards();
  for(const s of sides) s.waveColor=getComputedStyle(s.pick.parentElement).getPropertyValue("--ink");
  updateMuteLabels();
};
document.addEventListener("keydown",event=>{
  if(event.repeat||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||
     event.target.closest("select,textarea,input:not([type=range]),[contenteditable]")) return;
  const key=event.key.toLowerCase();
  const button=key==="c" && mode!==2 ? $("#compact") : mode===0 ?
    ({"1":sides[0].mute,"2":sides[1].mute,m:$("#quiet"),s:$("#swap")})[key] : null;
  if(button && !button.disabled){event.preventDefault();button.click();}
});
refreshRouting();
