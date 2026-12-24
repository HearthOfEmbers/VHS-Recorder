'use strict';
// Goes through the app the way a person would, with a pretend VCR.

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { describe, test } = require('node:test');
const { openApp } = require('../support/app');
const { inspect } = require('../support/video');

describe('the app', { concurrency: 3 }, () => {
test('records two tapes from start to finish', async (t) => {
  const { folder, page, problems } = await openApp(t, { fake: { appearsAfter: 10, maybe: ['Odd Grabber'] } });
  await page.getByRole('heading', { name: 'Plug in the USB stick' }).waitFor();
  await page.getByRole('button', { name: 'Odd Grabber' }).waitFor();
  await page.getByRole('heading', { name: 'Ready to record' }).waitFor();

  await page.getByLabel('What’s on this tape?').fill('Christmas 1994');
  await page.getByRole('button', { name: 'Start recording' }).click();
  await page.getByRole('heading', { name: 'Recording' }).waitFor();
  await page.getByText('0:00:03').waitFor();

  // A stray click on Stop doesn't end the recording.
  await page.getByRole('button', { name: 'Stop and save' }).click();
  await page.getByRole('button', { name: 'Keep recording' }).click();
  await page.getByText('0:00:05').waitFor();
  await page.getByRole('button', { name: 'Stop and save' }).click();
  await page.getByRole('button', { name: 'Yes, stop and save' }).click();
  await page.getByRole('heading', { name: 'Saved' }).waitFor();
  await page.getByText('Christmas 1994.mp4').waitFor();
  const film = inspect(path.join(folder, 'Christmas 1994.mp4'));
  assert.deepEqual(film.errors, []);
  assert.ok(film.seconds >= 5, `${film.seconds} seconds`);

  await page.getByRole('button', { name: 'Record another tape' }).click();
  await page.getByRole('heading', { name: 'Ready to record' }).waitFor();
  assert.equal(await page.getByLabel('What’s on this tape?').inputValue(), '');
  await page.getByRole('button', { name: 'Start recording' }).click();
  await page.getByText('0:00:02').waitFor();
  // The name can be filled in while the tape is playing.
  await page.getByLabel('What’s on this tape?').fill('Cottage');
  await page.getByRole('button', { name: 'Stop and save' }).click();
  await page.getByRole('button', { name: 'Yes, stop and save' }).click();
  await page.getByText('Cottage.mp4').waitFor();
  assert.deepEqual((await fs.readdir(folder)).sort(), ['Christmas 1994.mp4', 'Cottage.mp4']);
  assert.deepEqual(problems, []);
});

test('stops by itself at the end of the tape, and the box turns that off', async (t) => {
  const fake = { play: 5, then: 'snow', timings: { endAfterMs: 3000 } };
  const { page } = await openApp(t, { fake });
  await page.getByRole('button', { name: 'Start recording' }).click();
  await page.getByText('The tape ended, so recording stopped by itself.').waitFor();

  await page.getByRole('button', { name: 'Record another tape' }).click();
  await page.getByRole('heading', { name: 'Ready to record' }).waitFor();
  await page.getByLabel('Stop by itself when the tape ends').uncheck();
  await page.getByRole('button', { name: 'Start recording' }).click();
  await page.getByText('0:00:11').waitFor();
  await page.getByRole('button', { name: 'Stop and save' }).click();
  await page.getByRole('button', { name: 'Yes, stop and save' }).click();
  await page.getByRole('heading', { name: 'Saved' }).waitFor();
});

test('settings are kept, and offer the devices that are plugged in', async (t) => {
  const { app, page } = await openApp(t, { fake: { sound: false } });
  await page.getByText('it isn’t clear where the sound comes from').waitFor();
  await page.getByRole('button', { name: 'Choose the sound' }).click();
  await page.getByLabel('Sound comes from').selectOption('Microphone Array (Realtek Audio)');
  await page.getByLabel('Tapes were made in').selectOption('pal');
  await page.getByRole('button', { name: 'Done' }).click();
  const data = await app.evaluate(({ app: electron }) => electron.getPath('userData'));
  const saved = JSON.parse(await fs.readFile(path.join(data, 'settings.json'), 'utf8'));
  assert.equal(saved.audioName, 'Microphone Array (Realtek Audio)');
  assert.equal(saved.standard, 'pal');
});
});
