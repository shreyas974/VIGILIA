class VCapture extends AudioWorkletProcessor {
  constructor(){super();this.buf=new Int16Array(512);this.at=0;}
  process(inputs) {
    const a=inputs[0]?.[0];
    if(!a)return true;
    for(const value of a){
      this.buf[this.at++]=Math.max(-32768,Math.min(32767,Math.round(value*32768)));
      if(this.at===512){
        this.port.postMessage(this.buf.buffer,[this.buf.buffer]);
        this.buf=new Int16Array(512);this.at=0;
      }
    }
    return true;
  }
}
registerProcessor("vigilia-local-voice-capture",VCapture);
