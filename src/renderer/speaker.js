'use strict';
// Plays the sound of the tape as it arrives.

const speaker = {
  context: null,
  playAt: 0,

  play(bytes) {
    this.context ||= new AudioContext({ sampleRate: 48000, latencyHint: 'playback' });
    const samples = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >> 1);
    const length = samples.length >> 1;
    if (!length) return;
    const buffer = this.context.createBuffer(2, length, 48000);
    for (let side = 0; side < 2; side++) {
      const channel = buffer.getChannelData(side);
      for (let i = 0; i < length; i++) channel[i] = samples[i * 2 + side] / 32768;
    }
    const now = this.context.currentTime;
    // Stay a little behind so small hiccups can't be heard, but not far behind.
    if (this.playAt < now || this.playAt > now + 0.6) this.playAt = now + 0.15;
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.context.destination);
    source.start(this.playAt);
    this.playAt += buffer.duration;
  },
};
