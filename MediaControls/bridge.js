// This isolated script is present only on the loopback host. No audio passes here.
if (location.pathname === "/" && document.querySelector('meta[name="split-mixer"]')) {
  window.addEventListener("message", async event => {
    const m = event.data;
    if (event.source !== window || event.origin !== location.origin || m?.type !== "split-request") return;
    let result;
    try {
      result = await chrome.runtime.sendMessage({token:m.token, action:m.action});
    } catch {
      result = {error:"Reload SPLIT after enabling Media Controls."};
    }
    window.postMessage({type:"split-response",id:m.id,result},location.origin);
  });
  document.documentElement.dataset.mediaControls = "ready";
}
