'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { parseDeviceList, parseVideoOptions, pickAudio, pickFormat, pickFrameRate, pickInput, pickVideo, possibleSticks, vendorOf } = require('../../src/main/devices');
const { stickSources } = require('../../src/main/ffmpeg-args');

const LAPTOP_WITH_STICK = String.raw`
[in#0 @ 000001] "Integrated Webcam" (video)
[in#0 @ 000001]   Alternative name "@device_pnp_\\?\usb#vid_0c45&pid_6a06&mi_00#6&1#{65e8773d-8f56-11d0-a3b9-00a0c9223196}\global"
[in#0 @ 000001] "AV TO USB2.0" (video)
[in#0 @ 000001]   Alternative name "@device_pnp_\\?\usb#vid_534d&pid_0021&mi_00#7&2#{65e8773d-8f56-11d0-a3b9-00a0c9223196}\global"
[in#0 @ 000001] "Microphone Array (Realtek(R) Audio)" (audio)
[in#0 @ 000001]   Alternative name "@device_cm_{33D9A762-90C8-11D0-BD43-00A0C911CE86}\wave_{AAAA}"
[in#0 @ 000001] "Digital Audio Interface (AV TO USB2.0)" (audio)
[in#0 @ 000001]   Alternative name "@device_cm_{33D9A762-90C8-11D0-BD43-00A0C911CE86}\wave_{BBBB}"
Error opening input file dummy.
`;

const STICK_OPTIONS = `
[dshow @ 000001] DirectShow video device options (from video devices)
[dshow @ 000001]  Pin "Capture" (alternative pin name "0")
[dshow @ 000001]   vcodec=mjpeg  min s=720x480 fps=10 max s=720x480 fps=25
[dshow @ 000001]   vcodec=mjpeg  min s=720x480 fps=10 max s=720x480 fps=25 (pc, bt470bg/bt709/unknown, center)
[dshow @ 000001]   vcodec=mjpeg  min s=640x480 fps=10 max s=640x480 fps=25
[dshow @ 000001]   pixel_format=yuyv422  min s=480x320 fps=25 max s=480x320 fps=25
`;

const settings = { cable: 'composite', standard: 'ntsc', videoName: null, audioName: null };

test('finds the stick and its sound next to a webcam and a microphone', () => {
  const devices = parseDeviceList(LAPTOP_WITH_STICK);
  assert.equal(devices.video.length, 2);
  assert.equal(devices.audio.length, 2);
  const video = pickVideo(devices, null);
  assert.equal(video.name, 'AV TO USB2.0');
  assert.equal(vendorOf(video), '534d');
  assert.equal(pickAudio(devices, video, null).name, 'Digital Audio Interface (AV TO USB2.0)');
});

test('never uses a webcam or a laptop microphone by itself', () => {
  const devices = parseDeviceList(LAPTOP_WITH_STICK);
  devices.video.pop();
  assert.equal(pickVideo(devices, null), null);
  devices.audio.pop();
  assert.equal(pickAudio(devices, { name: 'AV TO USB2.0' }, null), null);
});

test('offers devices with unusual names instead of guessing', () => {
  const devices = { video: [{ name: 'HP TrueVision HD' }, { name: 'Integrated Webcam' }], audio: [] };
  assert.equal(pickVideo(devices, null), null);
  assert.deepEqual(possibleSticks(devices), ['HP TrueVision HD']);
});

test('uses the devices chosen in Settings', () => {
  const devices = parseDeviceList(LAPTOP_WITH_STICK);
  const video = pickVideo(devices, 'Integrated Webcam');
  assert.equal(video.name, 'Integrated Webcam');
  assert.equal(pickAudio(devices, video, 'Microphone Array (Realtek(R) Audio)').name, 'Microphone Array (Realtek(R) Audio)');
});

test('picks the full-size picture for the kind of tape', () => {
  const { formats } = parseVideoOptions(STICK_OPTIONS);
  assert.equal(formats.length, 3);
  const best = pickFormat(formats, 'ntsc');
  assert.deepEqual([best.kind, best.value, best.width, best.height], ['vcodec', 'mjpeg', 720, 480]);
  assert.equal(pickFrameRate(best, 'ntsc'), 25);

  const both = [
    { kind: 'pixel_format', value: 'yuyv422', width: 720, height: 576, minFps: 25, maxFps: 25 },
    { kind: 'pixel_format', value: 'yuyv422', width: 720, height: 480, minFps: 29.97, maxFps: 29.97 },
  ];
  assert.equal(pickFormat(both, 'ntsc').height, 480);
  assert.equal(pickFormat(both, 'pal').height, 576);
  assert.equal(pickFormat([], 'ntsc'), null);
});

test('picks the plug on sticks that have a switch for it', () => {
  const { inputs } = parseVideoOptions('[x]   Crossbar Input pin 0 - "Video Composite" \n[x]   Crossbar Input pin 1 - "S-Video" ');
  assert.equal(pickInput(inputs, 'composite').pin, 0);
  assert.equal(pickInput(inputs, 'svideo').pin, 1);
  assert.equal(pickInput([], 'svideo'), null);
});

test('opens the stick by its exact id and falls back to simpler ways', () => {
  const devices = parseDeviceList(LAPTOP_WITH_STICK);
  const video = pickVideo(devices, null);
  const audio = pickAudio(devices, video, null);
  const sources = stickSources({ video, audio, options: parseVideoOptions(STICK_OPTIONS), settings });
  const [first] = sources;
  assert.equal(first.untangle, true);
  assert.ok(first.args.join(' ').includes('-vcodec mjpeg -video_size 720x480 -framerate 25 -audio_buffer_size 50 -sample_rate 96000 -channels 1'));
  assert.equal(first.args.at(-1), `video=${video.id}:audio=${audio.id}`);
  assert.ok(sources.slice(1).every((source) => !source.untangle));
  assert.equal(sources.at(-1).hasSound, false);
});
