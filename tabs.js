"use strict";

// One Web Audio graph, shared by the two independent tab streams.
let context, merger, picking = false, dual=false;
let refreshRouting=()=>{};
let quiet=false;
function liveLevel(side){
  return side.muted || quiet ? 0 : side.slider.value / 100;
}
function setLiveLevel(side){
  side.gain?.gain.setTargetAtTime(liveLevel(side),context.currentTime,.012);
}
const info = document.querySelector("#info");
const stopBoth = document.querySelector("#stop");
const supported = navigator.mediaDevices?.getSupportedConstraints().suppressLocalAudioPlayback &&
                  navigator.mediaDevices?.getDisplayMedia;
const sides = ["Left", "Right"].map((name, index) => {
  const card = document.querySelector("template").content.firstElementChild.cloneNode(true);
  document.querySelector("section").append(card);
  const get = selector => card.querySelector(selector);
  get("b").textContent = name[0];
  get("h2 span").textContent = name + " ear";
  const side = {index, pick:get(".pick"), release:get(".release"), slider:get("input"),
                state:get(".state"), meter:get("i")};
  side.pick.textContent = "Choose " + name.toLowerCase() + " tab";
  side.release.setAttribute("aria-label","Release " + name.toLowerCase() + " tab");
  side.slider.setAttribute("aria-label",name + " volume");
  side.pick.onclick = () => choose(side);
  side.release.onclick = () => release(side);
  side.slider.oninput = () => {
    get("output").value = side.slider.value + "%";
    setLiveLevel(side);
  };
  return side;
});

function controls() {
  for (const s of sides) {
    s.pick.disabled = !supported || picking || !!s.stream;
    s.release.disabled = !s.stream;
    s.syncPlayer?.();
  }
  stopBoth.disabled = !sides.some(s => s.stream);
  refreshRouting();
}

function release(s, message = "Waiting for a tab") {
  const stream = s.stream;
  s.stream = null;
  s.disconnectOutput?.();
  s.state.removeAttribute("title");
  cancelAnimationFrame(s.frame);
  for (const node of [s.source,s.gain,s.analyser]) node?.disconnect();
  s.source = s.gain = s.analyser = null;
  stream?.getTracks().forEach(t => t.stop());
  s.meter.style.transform = "scaleX(0)";
  s.state.textContent = message;
  controls();
}

function route(ctx, bus, source, index, volume) {
  // Explicit mono uses the speaker downmix rules: stereo becomes (L+R)/2.
  const gain = ctx.createGain();
  gain.channelCountMode = "explicit";
  gain.channelCount = 1;
  gain.gain.value = volume;
  source.connect(gain);
  // Input 0 of the merger goes to the left ear, input 1 to the right.
  gain.connect(bus, 0, index);
  return gain;
}

function monitor(s) {
  s.analyser = context.createAnalyser();
  s.analyser.fftSize = 1024;
  s.gain.connect(s.analyser);
  const samples = new Float32Array(s.analyser.fftSize);
  const canvas=s.pick.parentElement.querySelector("canvas");
  const brush=canvas?.getContext("2d");
  s.waveColor=getComputedStyle(s.pick.parentElement).getPropertyValue("--ink");
  let lastDraw=0;
  function waveform(now) {
    if(!brush || !canvas.clientWidth || now-lastDraw<32) return;
    lastDraw=now;
    const dpr=window.devicePixelRatio||1;
    const w=canvas.clientWidth, h=canvas.clientHeight;
    if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){
      canvas.width=Math.round(w*dpr); canvas.height=Math.round(h*dpr);
    }
    brush.setTransform(dpr,0,0,dpr,0,0);
    brush.clearRect(0,0,w,h);
    brush.fillStyle=s.waveColor;
    const bars=Math.floor(w/5);
    for(let i=0;i<bars;i++){
      let max=0;
      for(let j=Math.floor(i*samples.length/bars);j<(i+1)*samples.length/bars;j++)
        max=Math.max(max,Math.abs(samples[j]));
      const size=Math.max(2,Math.min(1,Math.sqrt(max)*1.5)*h*.88);
      brush.globalAlpha=.22+Math.min(.78,max*9);
      brush.beginPath();
      brush.roundRect(i*5+1,(h-size)/2,3,size,1.5);
      brush.fill();
    }
  }
  function draw(now=0) {
    s.analyser.getFloatTimeDomainData(samples);
    waveform(now);
    let peak = 0;
    for (const x of samples) peak = Math.max(peak,Math.abs(x));
    s.meter.style.transform = "scaleX(" + Math.sqrt(Math.min(1,peak)) + ")";
    s.frame = requestAnimationFrame(draw);
  }
  draw();
}

async function choose(s) {
  picking = true;
  controls();
  s.state.textContent = "Select a browser tab with audio…";
  try {
    if (!context) {
      context = new AudioContext({latencyHint:"interactive"});
      merger = context.createChannelMerger(2);
      merger.connect(context.destination);
    }
    await context.resume();
    // The browser requires a user gesture for each picker and a video track.
    // No video is rendered. Keep both tracks together until release.
    s.stream = await navigator.mediaDevices.getDisplayMedia({
      video:{displaySurface:"browser"}, audio:{suppressLocalAudioPlayback:true,channelCount:2,echoCancellation:false,noiseSuppression:false,autoGainControl:false},
      selfBrowserSurface:"exclude", systemAudio:"exclude", surfaceSwitching:"exclude",
      monitorTypeSurfaces:"exclude"
    });
    const video = s.stream.getVideoTracks()[0];
    const audio = s.stream.getAudioTracks()[0];
    if (video?.getSettings().displaySurface !== "browser")
      throw Error("Choose a tab instead of a window or screen.");
    if (!audio) throw Error("Try again with Share tab audio enabled.");
    if (audio.getSettings().suppressLocalAudioPlayback === false)
      throw Error("Original audio still active. Try another compatible browser.");
    s.source = context.createMediaStreamSource(s.stream);
    if(dual) {
      s.gain=context.createGain();
      s.gain.gain.value=liveLevel(s);
      s.source.connect(s.gain);
    } else s.gain = route(context,merger,s.source,s.index,liveLevel(s));
    const current = s.stream;
    for (const track of current.getTracks()) {
      track.onended = () => { if (s.stream === current) release(s,"Tab sharing ended."); };
      if (track.readyState === "ended") throw Error("Tab sharing ended.");
    }
    s.state.textContent = "Connected · " + (video.label || "Browser tab");
    video.addEventListener("capturehandlechange",()=>s.syncPlayer?.());
    monitor(s);
    if(dual) await s.connectOutput();
  } catch (e) {
    release(s, e.name === "NotAllowedError" ? "Sharing cancelled or blocked. Try again." : e.message);
  } finally {
    picking = false;
    controls();
  }
}
function reset() { sides.forEach(s => release(s)); }
stopBoth.onclick = reset;
window.addEventListener("pagehide",reset);
if (!supported) info.textContent = "This browser cannot isolate tab playback here. Choose another browser with tab audio sharing.";
controls();
