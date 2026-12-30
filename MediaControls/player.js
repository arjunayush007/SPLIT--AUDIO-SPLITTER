const token = "split-"+crypto.randomUUID();
const music = location.hostname === "music.youtube.com";
function player() {
  return document.querySelector("#movie_player video.html5-main-video, ytmusic-player video, video.html5-main-video")
    || document.querySelector("video, audio");
}
function skipButton(action) {
  const next = action==="next";
  const selectors = music
    ? [next?"ytmusic-player-bar .next-button":"ytmusic-player-bar .previous-button",
       next?"ytmusic-player-bar #next":"ytmusic-player-bar #previous"]
    : [next?"#movie_player .ytp-next-button":"#movie_player .ytp-prev-button"];
  for (const selector of selectors) {
    const button=document.querySelector(selector);
    if (button && !button.matches('[disabled],[aria-disabled="true"],[hidden]') &&
        getComputedStyle(button).display!=="none") return button;
  }
  return null;
}
async function control(action) {
  const video=player();
  if (!video) return {error:"Start a video or song in this tab first."};
  if (action==="play") await video.play();
  else if (action==="pause") video.pause();
  else if (action==="next" || action==="previous") {
    const button=skipButton(action);
    if (!button) return {error:"No "+action+" item available in this player."};
    button.click();
  }
  return {paused:video.paused || video.ended, title:document.title.slice(0,180),
          next:!!skipButton("next"),previous:!!skipButton("previous")};
}
chrome.runtime.onMessage.addListener((m,sender,respond)=>{
  if (sender.id!==chrome.runtime.id || m.token!==token) return;
  control(m.action).then(respond,()=>respond({error:"Press play once in the source tab, then retry."}));
  return true;
});
async function identify() {
  const registered=await chrome.runtime.sendMessage({token,action:"register"});
  if (registered?.ok) navigator.mediaDevices.setCaptureHandleConfig({
    handle:token, exposeOrigin:false, permittedOrigins:["*"]
  });
}
identify().catch(()=>{});
window.addEventListener("pageshow",e=>{ if(e.persisted) identify().catch(()=>{}); });
