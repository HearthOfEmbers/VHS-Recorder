'use strict';
// Records pretend tapes with the real ffmpeg and checks the files.

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { describe, test } = require('node:test');
const { setTimeout: sleep } = require('node:timers/promises');
const { Recorder } = require('../../src/main/recorder');
const { fakeFinder } = require('../support/fake-stick');
const { FFMPEG, inspect, tones } = require('../support/video');

// Outside Electron there is no picture decoder, so shrink the job to ffmpeg.
const { spawnSync } = require('node:child_process');
function decodePicture(jpeg) {
  const { stdout } = spawnSync(FFMPEG, ['-loglevel', 'error', '-f', 'mjpeg', '-i', '-', '-f', 'rawvideo', '-pix_fmt', 'bgra', '-'], { input: jpeg, maxBuffer: 1e7 });
  return { data: stdout, width: 640, height: 480 };
}

async function setUp(t, fake, { settings, timings } = {}) {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'vhs-'));
  const recorder = new Recorder({
    ffmpeg: FFMPEG,
    find: fakeFinder(fake),
    decodePicture,
    settings: { saveFolder: folder, stopAtEnd: true, cable: 'composite', standard: 'ntsc', ...settings },
    timings: { lookAgainMs: 200, ...timings },
  });
  t.after(async () => {
    await recorder.close();
    await fs.rm(folder, { recursive: true });
  });
  const phase = async (wanted, seconds = 20) => {
    for (let i = 0; i < seconds * 20; i++) {
      if (recorder.state.phase === wanted) return recorder.state;
      await sleep(50);
    }
    throw new Error(`Still ${recorder.state.phase}, not ${wanted}: ${recorder.lastLog.slice(-5).join('\n')}`);
  };
  await recorder.begin();
  return { folder, phase, recorder };
}

describe('recording', { concurrency: 3 }, () => {
test('waits for the stick, previews, and saves one named video per tape', async (t) => {
  const { folder, phase, recorder } = await setUp(t, { appearsAfter: 1 });
  assert.equal(recorder.state.phase, 'searching');
  await phase('ready');
  await sleep(3500);
  for (const name of ['Christmas 1994', 'Beach: summer']) {
    recorder.name = name;
    recorder.startRecording();
    await phase('recording');
    await sleep(5000);
    recorder.stopRecording();
    const { saved } = await phase('saved');
    assert.equal(saved.reason, 'person');
    recorder.watch();
    await phase('ready');
  }
  assert.deepEqual((await fs.readdir(folder)).sort(), ['Beach summer.mp4', 'Christmas 1994.mp4']);

  const film = inspect(path.join(folder, 'Christmas 1994.mp4'));
  assert.deepEqual(film.errors, []);
  assert.ok(film.seconds > 4 && film.seconds < 7, `${film.seconds} seconds`);
  assert.match(film.video, /h264 \(High\).*yuv420p.*640x480 \[SAR 1:1 DAR 4:3\].*29\.97 fps/);
  assert.match(film.audio, /aac.*48000 Hz, stereo/);
  assert.deepEqual(tones(path.join(folder, 'Christmas 1994.mp4')), [440, 660]);
});

test('stops by itself when the tape ends, if asked to', async (t) => {
  const timings = { endAfterMs: 3000 };
  await t.test('on', async (t2) => {
    const { phase, recorder } = await setUp(t2, { play: 4 }, { timings });
    await phase('ready');
    recorder.startRecording();
    const { saved } = await phase('saved');
    assert.equal(saved.reason, 'ended');
    assert.ok(saved.length > 6000 && saved.length < 11000, `${saved.length} ms`);
  });
  await t.test('off', async (t2) => {
    const { phase, recorder } = await setUp(t2, { play: 2 }, { timings, settings: { stopAtEnd: false } });
    await phase('ready');
    recorder.startRecording();
    await phase('recording');
    await sleep(9000);
    assert.equal(recorder.state.phase, 'recording');
  });
});

test('keeps the recording when the stick is unplugged', async (t) => {
  const { phase, recorder } = await setUp(t, { unplugAfter: 6 });
  await phase('ready');
  recorder.startRecording();
  const { saved } = await phase('saved');
  assert.equal(saved.reason, 'unplugged');
  const film = inspect(saved.file);
  assert.deepEqual(film.errors, []);
  assert.ok(film.seconds > 5, `${film.seconds} seconds`);
});

test('a recording cut off by a crash can still be played next time', async (t) => {
  const { folder, phase, recorder } = await setUp(t, {});
  await phase('ready');
  recorder.startRecording();
  await phase('recording');
  await sleep(9000);
  recorder.state.phase = 'crashed';
  recorder.capture.process.kill('SIGKILL');
  await recorder.capture.finished;

  const next = new Recorder({ ffmpeg: FFMPEG, find: async () => ({ video: null, maybe: [] }), decodePicture, settings: { saveFolder: folder } });
  await next.begin();
  await next.close();
  const [rescued] = next.state.rescued;
  const film = inspect(rescued);
  assert.ok(film.frames > 90, `${film.frames} frames`);
});

test('records without sound when the stick has none', async (t) => {
  const { phase, recorder } = await setUp(t, { sound: false });
  const ready = await phase('ready');
  assert.equal(ready.hasSound, false);
  recorder.startRecording();
  await phase('recording');
  await sleep(2000);
  recorder.stopRecording();
  const { saved } = await phase('saved');
  const film = inspect(saved.file);
  assert.equal(film.audio, '');
  assert.ok(film.frames > 30);
});

test('copes with a stick that promises 25 pictures a second but sends 30', async (t) => {
  const scene = "testsrc2=s=720x480:r=25,settb=1/90000,setpts='N*3003+if(mod(N,7),0,1400)'";
  const { phase, recorder } = await setUp(t, { scene });
  await phase('ready');
  await sleep(4000);
  recorder.startRecording();
  await phase('recording');
  assert.ok(Math.abs(recorder.measuredRate - 30) < 1.5, `${recorder.measuredRate} a second`);
  await sleep(3000);
  recorder.stopRecording();
  const { saved } = await phase('saved');
  assert.match(inspect(saved.file).video, /29\.97 fps/);
});

test('says so when nothing was saved', async (t) => {
  const { folder, phase, recorder } = await setUp(t, {});
  await phase('ready');
  recorder.startRecording();
  await phase('recording');
  recorder.file = path.join(folder, 'nothing here.recording.mp4');
  recorder.stopRecording();
  assert.equal((await phase('ready')).failed, true);
  assert.equal(recorder.state.saved, null);
});

test('explains a folder that can’t be written to', async (t) => {
  const { folder, phase, recorder } = await setUp(t, {});
  await fs.writeFile(path.join(folder, 'file'), '');
  recorder.settings.saveFolder = path.join(folder, 'file', 'inside');
  await phase('ready');
  await recorder.startRecording();
  assert.equal((await phase('ready')).badFolder, true);
});
});
