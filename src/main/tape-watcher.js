'use strict';
// Decides whether something is playing. When a tape runs out, a VCR shows a
// plain blue or black screen, snow, or a frozen picture, and goes quiet.

const CELL = 16;
const SAME_COLOUR = 12;
const FLAT_SHARE = 0.85;
const SNOW_ROUGHNESS = 18;
// Real tape always has a little noise, so only a stuck picture is this still.
const FROZEN_CHANGE = 0.05;

const median = (values) => [...values].sort((a, b) => a - b)[values.length >> 1];

// Takes a picture as BGRA pixels. `flat` means nearly all of it averages out to
// one colour, `rough` how different neighbouring dots are. Snow is both flat
// and rough. A few letters such as "STOP" on a blue screen still count as flat.
function measurePicture({ data, width, height }) {
  const columns = Math.floor(width / CELL);
  const rows = Math.floor(height / CELL);
  const channels = [[], [], []];
  let difference = 0;
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const sums = [0, 0, 0];
      for (let y = 0; y < CELL; y++) {
        let at = ((row * CELL + y) * width + column * CELL) * 4;
        for (let x = 0; x < CELL; x++, at += 4) {
          sums[0] += data[at];
          sums[1] += data[at + 1];
          sums[2] += data[at + 2];
          if (x) difference += Math.abs(data[at + 1] - data[at - 3]);
        }
      }
      for (let c = 0; c < 3; c++) channels[c].push(sums[c] / (CELL * CELL));
    }
  }
  const cells = channels[0].length;
  const middle = channels.map(median);
  let same = 0;
  for (let i = 0; i < cells; i++) {
    if (channels.every((channel, c) => Math.abs(channel[i] - middle[c]) <= SAME_COLOUR)) same += 1;
  }
  return {
    cells: channels.flat(),
    flat: same / cells >= FLAT_SHARE,
    rough: difference / (cells * CELL * (CELL - 1)),
  };
}

function averageChange(a, b) {
  let total = 0;
  for (let i = 0; i < a.length; i++) total += Math.abs(a[i] - b[i]);
  return total / a.length;
}

class TapeWatcher {
  constructor({ endAfterMs, neverStartedMs }) {
    this.endAfterMs = endAfterMs;
    this.neverStartedMs = neverStartedMs;
    this.previous = null;
    this.blankSince = null;
    this.played = false;
  }

  // Call regularly with the newest picture, whether the sound is quiet, and
  // the time. Returns what is happening and whether the tape has run out.
  update(picture, quiet, now) {
    const frozen = Boolean(this.previous) && averageChange(this.previous.cells, picture.cells) < FROZEN_CHANGE;
    this.previous = picture;
    const snow = picture.flat && picture.rough > SNOW_ROUGHNESS;
    const blank = snow || ((picture.flat || frozen) && quiet);

    if (!blank) {
      this.blankSince = null;
      this.played = true;
    } else if (this.blankSince === null) {
      this.blankSince = now;
    }
    const blankFor = blank ? now - this.blankSince : 0;
    return {
      blank: snow || picture.flat,
      ended: blank && blankFor >= (this.played ? this.endAfterMs : this.neverStartedMs),
      played: this.played,
    };
  }
}

module.exports = { TapeWatcher, measurePicture };
