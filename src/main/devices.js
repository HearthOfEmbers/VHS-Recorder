'use strict';
// Reads what ffmpeg says about the video and sound devices plugged into the
// computer, and works out which one is the VHS capture stick.

// USB vendor ids of the chips found inside cheap RCA to USB sticks.
const STICK_VENDORS = {
  '534d': 'MacroSilicon',
  '1b71': 'Fushicai',
  '05e1': 'Syntek',
  'eb1a': 'eMPIA',
  '1c88': 'Somagic',
};
const MACROSILICON = '534d';

const STICK_NAMES = /av to usb|usb ?2\.0 ?(atv|av|grabber|video)|usb ?tv|easy(er|ier)?cap|stk1160|smi grabber|usb 28\d\d|video ?dvr|video grabber|video capture|av capture/i;
const NOT_STICK_NAMES = /cam(era)?\b|webcam|facetime|integrated|virtual|ndi|screen/i;
const STICK_SOUND_NAMES = /av to usb|usb ?2\.0 ?(atv|av|mic)|usb ?tv|easy(er|ier)?cap|stk1160|smi grabber|usb (28\d\d|emp) audio|usb digital audio|digital audio interface/i;

function vendorOf(device) {
  const match = /vid_([0-9a-f]{4})/i.exec(device.id || '');
  return match ? match[1].toLowerCase() : null;
}

function parseDeviceList(text) {
  const devices = { video: [], audio: [] };
  let current = [];
  for (const line of text.split(/\r?\n/)) {
    const named = /"(.+)" \(([a-z, ]+)\)\s*$/.exec(line);
    if (named) {
      current = [];
      for (const kind of ['video', 'audio']) {
        if (!named[2].includes(kind)) continue;
        const device = { name: named[1], id: null };
        devices[kind].push(device);
        current.push(device);
      }
      continue;
    }
    const alternative = /Alternative name "(.+)"\s*$/.exec(line);
    if (alternative) for (const device of current) device.id = alternative[1];
  }
  return devices;
}

function parseVideoOptions(text) {
  const formats = [];
  const inputs = [];
  for (const line of text.split(/\r?\n/)) {
    const format = /(vcodec|pixel_format)=(\S+)\s+min s=\d+x\d+ fps=([\d.]+) max s=(\d+)x(\d+) fps=([\d.]+)/.exec(line);
    if (format) {
      const entry = {
        kind: format[1],
        value: format[2],
        width: Number(format[4]),
        height: Number(format[5]),
        minFps: Number(format[3]),
        maxFps: Number(format[6]),
      };
      if (!formats.some((other) => JSON.stringify(other) === JSON.stringify(entry))) formats.push(entry);
      continue;
    }
    const input = /Crossbar Input pin (\d+) - "([^"]+)"/.exec(line);
    if (input) inputs.push({ pin: Number(input[1]), name: input[2] });
  }
  return { formats, inputs };
}

function looksLikeStick(device) {
  if (STICK_VENDORS[vendorOf(device)]) return true;
  if (NOT_STICK_NAMES.test(device.name)) return false;
  return STICK_NAMES.test(device.name);
}

// The person's own choice in Settings wins, then anything that is recognisably
// a capture stick. A lone unknown device that isn't a webcam is worth a try.
function pickVideo(devices, preferredName) {
  const preferred = devices.video.find((device) => device.name === preferredName);
  if (preferred) return preferred;
  const stick = devices.video.find(looksLikeStick);
  if (stick) return stick;
  const unknown = devices.video.filter((device) => !NOT_STICK_NAMES.test(device.name));
  return unknown.length === 1 ? unknown[0] : null;
}

// Only ever picks a sound device that clearly belongs to the stick. Guessing
// could record the room through a laptop's microphone instead of the tape.
function pickAudio(devices, video, preferredName) {
  const preferred = devices.audio.find((device) => device.name === preferredName);
  if (preferred) return preferred;
  const sameName = devices.audio.find((device) => device.name.toLowerCase().includes(video.name.toLowerCase()));
  return sameName || devices.audio.find((device) => STICK_SOUND_NAMES.test(device.name)) || null;
}

// VHS is 480 lines in North America and 576 in Europe. Prefer the full-size
// picture, then the smoothest, then the uncompressed one.
function pickFormat(formats, standard) {
  const lines = standard === 'pal' ? 576 : 480;
  const rate = standard === 'pal' ? 25 : 29.97;
  const cost = (format) => {
    const size = Math.abs(format.height - lines) * 10 + Math.abs(format.width - 720);
    const slow = Math.max(0, rate - format.maxFps - 0.05);
    return size * 1000 + slow * 100 + (format.kind === 'pixel_format' ? 0 : 1);
  };
  return [...formats].sort((a, b) => cost(a) - cost(b))[0] || null;
}

// ffmpeg refuses a frame rate the device didn't offer, so stay inside its range.
function pickFrameRate(format, standard) {
  const wanted = standard === 'pal' ? 25 : 29.97;
  return Math.min(Math.max(wanted, format.minFps), format.maxFps);
}

function pickInput(inputs, cable) {
  const wanted = cable === 'svideo' ? /s-?video/i : /composite/i;
  return inputs.find((input) => wanted.test(input.name)) || null;
}

module.exports = {
  MACROSILICON,
  looksLikeStick,
  parseDeviceList,
  parseVideoOptions,
  pickAudio,
  pickFormat,
  pickFrameRate,
  pickInput,
  pickVideo,
  vendorOf,
};
