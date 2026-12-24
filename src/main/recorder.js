'use strict';
// The heart of the app: finds the stick, shows the preview, records, and saves.
// It knows nothing about windows or buttons. It emits:
//   state  what is going on, for the screen
//   frame  a preview picture, as a JPEG
//   sound  preview sound, 16-bit stereo at 48 kHz
//   level  how loud the sound is, from 0 to 1

const { EventEmitter } = require('node:events');
const { setTimeout: sleep } = require('node:timers/promises');
const { Capture } = require('./capture');
const { captureArgs } = require('./ffmpeg-args');
const { finishRecording, freeSpace, newRecordingPath, rescueUnfinished } = require('./files');
const { TapeWatcher, measurePicture } = require('./tape-watcher');

const MINUTE = 60 * 1000;
const QUIET = 0.006;
const TIMINGS = {
  lookAgainMs: 2000,
  firstPictureMs: 8000,
  checkMs: 500,
  // Home tapes often have gaps between recordings, so wait well past those.
  endAfterMs: 5 * MINUTE,
  neverStartedMs: 20 * MINUTE,
};
const LOW_SPACE = 500 * 1024 * 1024;
const BYTES_PER_HOUR = 3.7e9;

function loudness(samples) {
  let total = 0;
  const count = samples.length >> 1;
  for (let i = 0; i < count; i++) total += (samples.readInt16LE(i * 2) / 32768) ** 2;
  return count ? Math.sqrt(total / count) : 0;
}

// Sticks don't always run at the speed they claim, so go by what arrived.
function outputFrameRate(measured, standard) {
  if (measured > 23 && measured < 26.5) return '25';
  if (measured > 47 && measured < 52) return '50';
  if (measured > 55 && measured < 65) return '60000/1001';
  if (measured > 26.5 && measured < 33) return '30000/1001';
  return standard === 'pal' ? '25' : '30000/1001';
}

class Recorder extends EventEmitter {
  constructor({ ffmpeg, find, decodePicture, settings, timings = {} }) {
    super();
    this.ffmpeg = ffmpeg;
    this.find = find;
    this.decodePicture = decodePicture;
    this.settings = settings;
    this.timings = { ...TIMINGS, ...timings };
    this.turn = 0;
    this.capture = null;
    this.workingSource = {};
    this.lastLog = [];
    this.refusals = [];
    this.name = '';
    this.state = {
      phase: 'searching',
      problem: null,
      video: null,
      audio: null,
      maybe: [],
      hasSound: false,
      blank: true,
      played: false,
      startedAt: null,
      hoursLeft: null,
      badFolder: false,
      failed: false,
      saved: null,
      rescued: [],
    };
  }

  set(changes) {
    this.state = { ...this.state, ...changes };
    this.emit('state', this.state);
  }

  async begin() {
    this.checker = setInterval(() => this.check(), this.timings.checkMs);
    this.set({ rescued: await rescueUnfinished(this.settings.saveFolder) });
    this.watch();
  }

  // Looks for the stick and keeps the preview running until something else
  // takes over by raising `turn`.
  async watch() {
    const turn = ++this.turn;
    const mine = () => turn === this.turn;
    this.set({ phase: 'searching', saved: null, startedAt: null });
    await this.closeCapture();
    while (mine()) {
      let found;
      try {
        found = await this.find(this.settings);
      } catch (error) {
        // ffmpeg itself wouldn't run. Antivirus programs sometimes remove it.
        this.lastLog = [String(error)];
        if (!mine()) return;
        this.set({ phase: 'searching', problem: 'broken' });
        await sleep(this.timings.lookAgainMs);
        continue;
      }
      if (!mine()) return;
      this.found = found;
      if (!found.video) {
        this.set({ phase: 'searching', problem: null, video: null, audio: null, maybe: found.maybe });
        await sleep(this.timings.lookAgainMs);
        continue;
      }
      const capture = await this.open(found, null, mine);
      if (!mine()) {
        if (capture) capture.stop();
        return;
      }
      if (!capture) {
        this.set({ phase: 'searching', problem: 'busy', video: found.video.name });
        await sleep(this.timings.lookAgainMs);
        continue;
      }
      this.set({
        phase: 'ready',
        problem: null,
        video: found.video.name,
        audio: found.audio ? found.audio.name : null,
        hasSound: capture.hasSound,
        hoursLeft: await this.hoursLeft(),
      });
      await capture.finished;
    }
  }

  // Tries each way of opening the stick, starting with the one that worked
  // last time. Resolves once pictures arrive. Some sticks send nothing until a
  // tape plays, so one that stays open without pictures is fine too.
  async open(found, recordTo, wanted = () => true) {
    const known = this.workingSource.name === found.video.name ? this.workingSource.index : 0;
    const order = found.sources.map((_, i) => i);
    if (known > 0 && known < order.length) order.unshift(...order.splice(known, 1));

    this.refusals = [];
    for (const index of order) {
      const source = found.sources[index];
      const frameRate = outputFrameRate(this.measuredRate, this.settings.standard);
      const args = captureArgs({ source, standard: this.settings.standard, frameRate, recordTo });
      const capture = new Capture(this.ffmpeg, args);
      capture.hasSound = source.hasSound;
      const firstPicture = new Promise((resolve) => capture.once('frame', resolve));
      await Promise.race([firstPicture, capture.finished, sleep(this.timings.firstPictureMs)]);
      if (!wanted()) return capture;
      if (!capture.exited) {
        this.workingSource = { name: found.video.name, index };
        this.use(capture);
        return capture;
      }
      this.refusals.push([`Tried: ${args.join(' ')}`, ...capture.log.slice(-15)].join('\n'));
    }
    return null;
  }

  use(capture) {
    this.capture = capture;
    this.latest = null;
    this.soundTotal = 0;
    this.soundChunks = 0;
    this.steady = null;
    const openedAt = Date.now();
    this.watcher = new TapeWatcher(this.timings);
    capture.on('frame', (jpeg) => {
      this.latest = jpeg;
      // The first pictures come in a burst, so only count speed after those.
      if (!this.steady && Date.now() - openedAt > 1000) this.steady = { at: Date.now(), frames: capture.frames };
      this.emit('frame', jpeg);
    });
    capture.on('sound', (samples) => {
      const level = loudness(samples);
      this.soundTotal += level;
      this.soundChunks += 1;
      this.emit('sound', samples);
      this.emit('level', level);
    });
  }

  async closeCapture(patienceMs) {
    const capture = this.capture;
    this.capture = null;
    if (!capture) return;
    await capture.stop(patienceMs);
    this.lastLog = capture.log;
  }

  // Runs twice a second: is a picture playing, has the tape run out, and is
  // there still room on the disk?
  check() {
    if (!this.capture || !this.latest) return;
    if (!['ready', 'recording'].includes(this.state.phase)) return;
    if (this.latest !== this.measuredFrame) {
      const picture = this.decodePicture(this.latest);
      this.measuredFrame = this.latest;
      this.measured = measurePicture(picture);
    }
    const quiet = this.soundChunks === 0 || this.soundTotal / this.soundChunks < QUIET;
    this.soundTotal = 0;
    this.soundChunks = 0;
    const now = Date.now();
    const { blank, played, ended } = this.watcher.update(this.measured, quiet, now);
    if (blank !== this.state.blank || played !== this.state.played) this.set({ blank, played });
    if (this.state.phase !== 'recording') return;

    if (ended && this.settings.stopAtEnd) {
      this.stopRecording(played ? 'ended' : 'nothing-played');
    } else if (!this.spaceCheckedAt || now - this.spaceCheckedAt > 10000) {
      this.spaceCheckedAt = now;
      freeSpace(this.settings.saveFolder).then((bytes) => {
        if (bytes < LOW_SPACE) this.stopRecording('full');
      }, () => {});
    }
  }

  async hoursLeft() {
    const bytes = await freeSpace(this.settings.saveFolder).catch(() => null);
    return bytes === null ? null : Math.max(0, bytes - LOW_SPACE) / BYTES_PER_HOUR;
  }

  // Pictures a second, or null if the preview hasn't run long enough to tell.
  measureRate() {
    const watched = this.steady ? Date.now() - this.steady.at : 0;
    return watched > 2500 ? ((this.capture.frames - this.steady.frames) * 1000) / watched : null;
  }

  async startRecording() {
    if (this.state.phase !== 'ready' || !this.capture) return;
    const turn = ++this.turn;
    const mine = () => turn === this.turn;
    this.measuredRate = this.measureRate();
    this.set({ phase: 'starting', problem: null, badFolder: false, failed: false, played: false, saved: null, rescued: [] });
    await this.closeCapture(3000);

    let file;
    try {
      file = await newRecordingPath(this.settings.saveFolder);
    } catch (error) {
      this.lastLog = [String(error)];
      this.set({ badFolder: true });
      this.watch();
      return;
    }
    // Windows can take a moment to let go of the stick after the preview.
    let capture = null;
    for (let attempt = 0; attempt < 3 && !capture; attempt++) {
      if (attempt) await sleep(1000);
      capture = await this.open(this.found, file, mine);
    }
    if (!mine()) {
      if (capture) await capture.stop();
      return;
    }
    if (!capture) {
      this.watch();
      return;
    }
    this.file = file;
    this.set({ phase: 'recording', startedAt: Date.now(), hasSound: capture.hasSound });
    capture.finished.then(() => {
      if (this.state.phase === 'recording') this.stopRecording('unplugged');
    });
  }

  stopRecording(reason = 'person') {
    if (this.state.phase === 'recording') this.saving = this.save(reason);
    return this.saving;
  }

  async save(reason) {
    const length = Date.now() - this.state.startedAt;
    this.set({ phase: 'saving' });
    await this.closeCapture(60000);
    const { file, error } = await finishRecording(this.file, this.name);
    if (error) this.lastLog.push(String(error));
    if (!file) {
      this.set({ failed: true });
      this.watch();
      return;
    }
    if (reason === 'unplugged' && this.lastLog.some((line) => /no space left|file too large/i.test(line))) reason = 'full';
    this.name = '';
    this.set({ phase: 'saved', startedAt: null, saved: { file, length, reason } });
  }

  // After changing which devices to use, start over with the new ones.
  reopen() {
    if (['searching', 'ready'].includes(this.state.phase)) this.watch();
  }

  async close() {
    clearInterval(this.checker);
    await this.stopRecording('closed');
    this.turn += 1;
    await this.closeCapture(2000);
  }
}

module.exports = { Recorder, loudness, outputFrameRate };
