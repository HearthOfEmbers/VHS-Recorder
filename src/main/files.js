'use strict';
// Naming, saving and rescuing the video files.

const fs = require('node:fs/promises');
const path = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');

const UNFINISHED = '.recording.mp4';

function defaultName(date = new Date()) {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `VHS tape ${date.getDate()} ${months[date.getMonth()]} ${date.getFullYear()}`;
}

// Windows doesn't allow some characters and a few old device names in file names.
function safeName(name, fallback = defaultName()) {
  const cleaned = String(name || '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .slice(0, 100)
    .replace(/^[. ]+|[. ]+$/g, '');
  if (!cleaned) return fallback;
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(cleaned) ? `Tape ${cleaned}` : cleaned;
}

async function exists(file) {
  return fs.access(file).then(() => true, () => false);
}

async function freePath(folder, name, ending = '.mp4') {
  for (let copy = 1; ; copy++) {
    const file = path.join(folder, `${name}${copy > 1 ? ` (${copy})` : ''}${ending}`);
    if (!(await exists(file))) return file;
  }
}

async function newRecordingPath(folder) {
  await fs.mkdir(folder, { recursive: true });
  return freePath(folder, defaultName(), UNFINISHED);
}

// Gives a finished recording its proper name. An antivirus program can hold on
// to a new file for a moment, so try a few times. If that never works the tape
// is still there under its temporary name.
async function finishRecording(file, name) {
  const { size } = await fs.stat(file).catch(() => ({ size: 0 }));
  if (size === 0) return { file: null, error: new Error(`Nothing was written to ${file}`) };
  let error;
  for (let attempt = 0; attempt < 6; attempt++) {
    if (attempt) await sleep(500);
    try {
      const target = await freePath(path.dirname(file), safeName(name));
      await fs.rename(file, target);
      return { file: target };
    } catch (problem) {
      error = problem;
    }
  }
  return { file, error };
}

// If the app or the computer went down while recording, the unfinished file is
// still playable. Give it a normal name so it can be found.
async function rescueUnfinished(folder) {
  const rescued = [];
  const names = await fs.readdir(folder).catch(() => []);
  for (const name of names.filter((entry) => entry.endsWith(UNFINISHED))) {
    const file = path.join(folder, name);
    const { size } = await fs.stat(file);
    if (size < 100 * 1024) {
      await fs.unlink(file);
      continue;
    }
    const target = await freePath(folder, `${name.slice(0, -UNFINISHED.length)} (rescued)`);
    await fs.rename(file, target);
    rescued.push(target);
  }
  return rescued;
}

async function freeSpace(folder) {
  const { bavail, bsize } = await fs.statfs(folder);
  return bavail * bsize;
}

module.exports = { defaultName, finishRecording, freeSpace, newRecordingPath, rescueUnfinished, safeName };
