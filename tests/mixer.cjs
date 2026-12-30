const {chromium}=require('playwright'), fs=require('fs'),path=require('path'),assert=require('assert');
const home=path.resolve(__dirname,'..'), ext=path.join(home,'MediaControls');
// All page requests are intercepted. The simulated players use silent WAVs.
const silence=fs.readFileSync(path.join(home,"demo","Left.wav"));
silence.fill(0,silence.indexOf("data")+8);
const shot=async (page,name)=>{
  if(process.env.SPLIT_SCREENSHOTS)await page.screenshot({path:path.join(process.env.SPLIT_SCREENSHOTS,name+".png"),fullPage:true});
};
(async()=>{
const ctx=await chromium.launchPersistentContext('',{
channel:'chromium', headless:true, args:['--disable-extensions-except='+ext,'--load-extension='+ext,'--auto-select-tab-capture-source-by-title=Fixture A','--mute-audio','--autoplay-policy=no-user-gesture-required']});
try {
await ctx.route('**/*',async route=>{
  const u=new URL(route.request().url());
  if(u.hostname==='127.0.0.1'){
    if(u.pathname==='/watch') return;
    if(u.pathname==='/outputs') return route.fulfill({json:[{id:'a',name:'Studio headphones'},{id:'b',name:'USB headset'}]});
    if(u.pathname==='/control')return route.fulfill({json:{apps:[{name:'System sounds',level:100,mute:'Mute'},{name:'Brave',level:35,mute:'Mute'}],device:0,devices:['Speakers (Realtek Audio)'],files:['Left.wav','Right.wav'],browser:'Brave'}});
    return route.fulfill({path:path.join(home,u.pathname==='/'?'Desktop.html':u.pathname.slice(1))});
  }
  if(u.hostname.endsWith('youtube.com')&&route.request().resourceType()==='document')
    return route.fulfill({contentType:'text/html',body:'<title>Fixture A</title><div id="movie_player"><video class="html5-main-video"></video><button class="ytp-next-button">Next</button><button class="ytp-prev-button">Previous</button></div><ytmusic-player-bar><button class="next-button">Next</button><button class="previous-button">Previous</button></ytmusic-player-bar><script>const v=document.querySelector("video");window.n=0;v.src="/silence.wav";v.loop=true;v.play();document.onclick=e=>{if(e.target.tagName==="BUTTON")n+=e.target.textContent==="Next"?1:-1}; const ac=new AudioContext(); const osc=ac.createOscillator(),gain=ac.createGain();gain.gain.value=0;osc.connect(gain).connect(ac.destination);osc.start();</script>'});
  if(u.pathname==='/silence.wav') return route.fulfill({contentType:'audio/wav',body:silence});
  await route.abort();
});
const mixer=await ctx.newPage();
const errors=[];mixer.on('pageerror',e=>errors.push(e.message));
await mixer.goto('http://127.0.0.1:51234/#test');
mixer.setDefaultTimeout(10000);
await mixer.setViewportSize({width:940,height:826});
await mixer.locator("#remote.ready").waitFor();
await shot(mixer,"idle");console.log(await mixer.locator('#remote').innerText());
for(const [width,height] of [[320,640],[390,740],[720,620],[940,826]]) {
  await mixer.setViewportSize({width,height});
  for(const [index,name] of ["live","files","mixer"].entries()){
    await mixer.locator("nav button").nth(index).click();
    await mixer.waitForTimeout(120);
    const sizes=await mixer.evaluate(()=>[document.documentElement.scrollWidth,innerWidth]);
    assert(sizes[0]<=sizes[1],"Overflow "+name+" at "+width);
    if(width===940 || width===390) await shot(mixer,name+width);
  }
  await mixer.locator("nav button").first().click();
}
await mixer.click("#headphones");
await mixer.locator(".outputs select").first().selectOption("a");
await mixer.locator(".outputs select").last().selectOption("a");
assert(await mixer.locator("#live .pick").first().isDisabled());
await mixer.locator(".outputs select").last().selectOption("b");
assert(await mixer.locator("#live .pick").first().isEnabled());
await shot(mixer,"dual");
await mixer.click("#ears");
const test=[];
for(const host of ['www','music']){
  const p=await ctx.newPage();
  await p.goto('https://'+host+'.youtube.com/watch?v=test');
  await p.waitForTimeout(450);
  await mixer.bringToFront();
  await mixer.locator('#live .pick').nth(test.length).click();
  await mixer.locator("#live .toggle:enabled").nth(test.length).waitFor();
  console.log(await mixer.evaluate(()=>sides.map(s=>[s.state.innerText,!!s.stream,!!captureId(s),s.pick.previousSibling.textContent])));
  await p.evaluate(()=>document.title='Identical');
  test.push(p);
}
const [a,b]=test;
async function click(label){await mixer.getByRole('button',{name:label,exact:true}).click();await mixer.waitForTimeout(150);}
await shot(mixer,"active");
await click("Mute left ear");
await mixer.waitForFunction(()=>sides[0].gain.gain.value<.001);
const levels=async()=>mixer.evaluate(()=>sides.map(s=>liveLevel(s)));
assert.deepEqual(await levels(),[0,.25]);
await mixer.keyboard.press("m");
assert.deepEqual(await levels(),[0,0]);
await mixer.keyboard.press("m");
assert.deepEqual(await levels(),[0,.25]);
await mixer.keyboard.press("s");
assert.deepEqual(await levels(),[.25,0]);
await mixer.waitForFunction(()=>sides[0].gain.gain.value>.24 && sides[1].gain.gain.value<.001);
await click("Pause on left");
assert(await b.evaluate(()=>v.paused));assert(!await a.evaluate(()=>v.paused));
await click("Play on left");
await click("Unmute right ear");
await mixer.keyboard.press("c");
assert(await mixer.locator("body.compact").count());
await shot(mixer,"compact");
await click("Swap ears");
await click("Pause on right");
assert(await b.evaluate(()=>v.paused)); assert(!await a.evaluate(()=>v.paused));
await click('Play on right');assert(!await b.evaluate(()=>v.paused));
await click('Next on right');assert.equal(await b.evaluate(()=>n),1);assert.equal(await a.evaluate(()=>n),0);
await click('Previous on left');assert.equal(await a.evaluate(()=>n),-1);
await click('Release right tab');
await click('Pause on left');assert(await a.evaluate(()=>v.paused));assert(!await b.evaluate(()=>v.paused));
assert.deepEqual(errors,[]);console.log('PASS layouts, duplicate device guard, mute restore, compact, swap and per-tab transport');
}finally{await ctx.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
