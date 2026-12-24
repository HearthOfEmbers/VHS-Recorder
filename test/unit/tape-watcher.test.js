'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { TapeWatcher, measurePicture } = require('../../src/main/tape-watcher');

const WIDTH = 640;
const HEIGHT = 480;

function picture(colourAt) {
  const data = Buffer.alloc(WIDTH * HEIGHT * 4, 255);
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) data.set(colourAt(x, y), (y * WIDTH + x) * 4);
  }
  return measurePicture({ data, width: WIDTH, height: HEIGHT });
}

const wobble = (amount) => (Math.random() - 0.5) * amount;
const blue = () => picture(() => [190 + wobble(8), 40 + wobble(8), 20 + wobble(8)]);
const blueWithText = () => picture((x, y) => (y > 40 && y < 80 && x > 40 && x < 240 ? [255, 255, 255] : [190, 40, 20]));
const snow = () => picture(() => Array(3).fill(Math.random() * 255));
const scene = (shift = 0) => picture((x, y) => [(x + shift) % 256, y / 2, (x + y) % 256]);
const darkScene = (shift = 0) => picture((x, y) => Array(3).fill(Math.hypot(x - 320 - shift, y - 240) < 150 ? 70 : 12));

test('knows a playing picture from an empty one', () => {
  for (const empty of [blue(), blueWithText(), snow()]) assert.equal(empty.flat, true);
  for (const playing of [scene(), darkScene()]) assert.equal(playing.flat, false);
});

function watch(steps) {
  const watcher = new TapeWatcher({ endAfterMs: 5000, neverStartedMs: 20000 });
  let now = 0;
  let endedAt = null;
  for (const { seconds, make, quiet = true } of steps) {
    for (let i = 0; i < seconds; i++, now += 1000) {
      const { ended } = watcher.update(make(i), quiet, now);
      if (ended && endedAt === null) endedAt = now / 1000;
    }
  }
  return endedAt;
}

test('ends after a long blue, snowy or frozen stretch', () => {
  const playing = { seconds: 5, make: (i) => scene(i * 5), quiet: false };
  assert.equal(watch([playing, { seconds: 10, make: blue }]), 10);
  assert.equal(watch([playing, { seconds: 10, make: snow, quiet: false }]), 10);
  const still = scene(3);
  assert.ok(watch([playing, { seconds: 10, make: () => still }]) <= 11);
});

test('keeps going through short gaps, silent films and sound over a black picture', () => {
  const playing = { seconds: 4, make: (i) => scene(i * 5), quiet: false };
  assert.equal(watch([playing, { seconds: 4, make: blue }, playing, { seconds: 4, make: blue }]), null);
  assert.equal(watch([{ seconds: 15, make: (i) => scene(i * 5) }]), null);
  assert.equal(watch([playing, { seconds: 15, make: blue, quiet: false }]), null);
});

test('waits longer when nothing has played yet', () => {
  assert.equal(watch([{ seconds: 25, make: blue }]), 20);
});
