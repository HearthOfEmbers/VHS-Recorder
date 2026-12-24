'use strict';
// Reads facts about a finished video with ffmpeg, by decoding all of it.

const { execFileSync, spawnSync } = require('node:child_process');
const path = require('node:path');

const FFMPEG = path.join(__dirname, '..', '..', 'vendor', `${process.platform}-${process.arch}`, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');

function inspect(file) {
  const { stderr } = spawnSync(FFMPEG, ['-hide_banner', '-i', file, '-f', 'null', '-'], { encoding: 'utf8' });
  const [, h, m, s] = /Duration: (\d+):(\d+):([\d.]+)/.exec(stderr) || [];
  return {
    seconds: Number(h) * 3600 + Number(m) * 60 + Number(s),
    video: (/Video: .*/.exec(stderr) || [''])[0],
    audio: (/Audio: .*/.exec(stderr) || [''])[0],
    frames: Number(/frame=\s*(\d+)(?![\s\S]*frame=)/.exec(stderr)?.[1]),
    errors: stderr.split('\n').filter((line) => /error|invalid|corrupt/i.test(line)),
  };
}

// The strongest tone in each ear, in Hz, by counting zero crossings.
function tones(file) {
  const raw = execFileSync(FFMPEG, ['-loglevel', 'error', '-ss', '1', '-t', '1', '-i', file, '-f', 's16le', '-ac', '2', '-ar', '48000', '-'], { maxBuffer: 1e8 });
  return [0, 2].map((offset) => {
    let crossings = 0;
    for (let i = 4; i + 4 <= raw.length; i += 4) {
      if (raw.readInt16LE(i - 4 + offset) < 0 && raw.readInt16LE(i + offset) >= 0) crossings += 1;
    }
    return Math.round((crossings * 192000) / raw.length);
  });
}

module.exports = { FFMPEG, inspect, tones };
