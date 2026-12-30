"use strict";
// Accumulate short, interleaved 16-bit stereo blocks on the audio thread.
// Output stays silent here. Only the native endpoint plays these samples.
class StereoSender extends AudioWorkletProcessor {
  constructor(){
    super();
    this.frame=new Int16Array(1024);
    this.pos=0;
    this.credits=8;
    this.port.onmessage=()=>this.credits++;
  }
  process(inputs){
    const [l,r=l]=inputs[0];
    if(!l) return true;
    for(let i=0;i<l.length;i++){
      this.frame[this.pos++]=Math.round(Math.max(-1,Math.min(1,l[i]))*32767);
      this.frame[this.pos++]=Math.round(Math.max(-1,Math.min(1,r[i]))*32767);
      if(this.pos===this.frame.length){
        if(this.credits>0){
          this.credits--;
          this.port.postMessage(this.frame);
        }
        this.pos=0;
      }
    }
    return true;
  }
}
registerProcessor("stereo-sender",StereoSender);
