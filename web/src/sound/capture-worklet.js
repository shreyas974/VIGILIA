// Audio worklet that forwards the microphone's first channel to the page in chunks of about a
// quarter of a second. The samples go only to the page's own sound worker; nothing is stored.

const CHUNK = 4096;

class CaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Float32Array(CHUNK);
    this.filled = 0;
    this.revision = 0;
    this.paused = false;
    this.port.onmessage = ({data}) => {
      this.revision = data.revision;
      this.paused = data.paused;
      this.filled = 0;
    };
  }

  process(inputs) {
    if (this.paused) return true;
    const channel = inputs[0]?.[0];
    if (channel) {
      let offset = 0;
      while (offset < channel.length) {
        const n = Math.min(CHUNK - this.filled, channel.length - offset);
        this.buffer.set(channel.subarray(offset, offset + n), this.filled);
        this.filled += n;
        offset += n;
        if (this.filled === CHUNK) {
          this.port.postMessage({ samples: this.buffer, revision: this.revision }, [this.buffer.buffer]);
          this.buffer = new Float32Array(CHUNK);
          this.filled = 0;
        }
      }
    }
    return true;
  }
}

registerProcessor("vigilia-capture", CaptureProcessor);
