/** The microphone in 32 ms pieces of 16-bit sound, for the local voice service. Nothing is kept. */
class Capture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.piece = new Int16Array(512);
    this.at = 0;
  }

  process(inputs) {
    const heard = inputs[0]?.[0];
    if (!heard) return true;
    for (const value of heard) {
      this.piece[this.at++] = Math.max(-32768, Math.min(32767, Math.round(value * 32768)));
      if (this.at === 512) {
        this.port.postMessage(this.piece.buffer, [this.piece.buffer]);
        this.piece = new Int16Array(512);
        this.at = 0;
      }
    }
    return true;
  }
}
registerProcessor("vigilia-voice-capture", Capture);
