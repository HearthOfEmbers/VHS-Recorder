'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { finishRecording, newRecordingPath, rescueUnfinished, safeName } = require('../../src/main/files');
const { JpegSplitter } = require('../../src/main/capture');
const { outputFrameRate } = require('../../src/main/recorder');

test('turns any label into a name Windows accepts', () => {
  assert.equal(safeName('Christmas 1994'), 'Christmas 1994');
  assert.equal(safeName('  Mum & Dad: wedding 12/6/88?  '), 'Mum & Dad wedding 12 6 88');
  assert.equal(safeName('Noël à Montréal.'), 'Noël à Montréal');
  assert.equal(safeName('con'), 'Tape con');
  assert.match(safeName('  ../ '), /^VHS tape /);
  assert.match(safeName(''), /^VHS tape \d+ \w+ \d+$/);
});

test('never overwrites a tape, and rescues unfinished ones', async (t) => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'vhs-'));
  t.after(() => fs.rm(folder, { recursive: true }));
  for (const expected of ['Holiday.mp4', 'Holiday (2).mp4']) {
    const file = await newRecordingPath(folder);
    await fs.writeFile(file, 'x');
    assert.equal(path.basename((await finishRecording(file, 'Holiday')).file), expected);
  }
  await fs.writeFile(await newRecordingPath(folder), Buffer.alloc(200 * 1024));
  const rescued = await rescueUnfinished(folder);
  assert.equal(rescued.length, 1);
  assert.match(path.basename(rescued[0]), /^VHS tape .* \(rescued\)\.mp4$/);
  assert.deepEqual(await rescueUnfinished(path.join(folder, 'missing')), []);
});

test('cuts the preview stream into pictures wherever the chunks fall', () => {
  const jpeg = (fill) => Buffer.from([0xff, 0xd8, ...Array(20).fill(fill), 0xff, 0x00, 0xff, 0xd9]);
  const stream = Buffer.concat([jpeg(1), jpeg(2), jpeg(3)]);
  for (const size of [1, 7, 25, 100]) {
    const frames = [];
    const splitter = new JpegSplitter((frame) => frames.push(Buffer.from(frame)));
    for (let at = 0; at < stream.length; at += size) splitter.push(stream.subarray(at, at + size));
    assert.deepEqual(frames, [jpeg(1), jpeg(2), jpeg(3)]);
  }
});

test('records at the speed the pictures really arrive', () => {
  assert.equal(outputFrameRate(29.8, 'ntsc'), '30000/1001');
  assert.equal(outputFrameRate(25.1, 'ntsc'), '25');
  assert.equal(outputFrameRate(null, 'ntsc'), '30000/1001');
  assert.equal(outputFrameRate(null, 'pal'), '25');
});
