'use strict';

const $ = (id) => document.getElementById(id);
const show = (id, visible) => { $(id).hidden = !visible; };

let state = null;
let searchingSince = Date.now();
let quietSince = Date.now();
let warningAction = null;

function lengthInWords(ms) {
  const minutes = Math.round(ms / 60000);
  if (minutes < 1) return 'less than a minute';
  const parts = [];
  const add = (count, word) => count && parts.push(`${count} ${word}${count > 1 ? 's' : ''}`);
  add(Math.floor(minutes / 60), 'hour');
  add(minutes % 60, 'minute');
  return parts.join(' ');
}

const fileName = (file) => file.split(/[\\/]/).pop();

function searchMessage() {
  if (state.problem === 'broken') {
    return ['Something is missing', 'Part of VHS Recorder could not start. Please install VHS Recorder again.'];
  }
  if (state.problem === 'busy' && state.blocked.camera) {
    return ['Windows is blocking the stick', 'Windows treats the USB stick like a camera. In the settings page, turn on “Let desktop apps access your camera”.'];
  }
  if (state.problem === 'busy') {
    return ['The stick won’t open', 'Close any other program that might be using it, or unplug it and plug it back in. This keeps trying by itself.'];
  }
  const waiting = Date.now() - searchingSince > 20000;
  return ['Plug in the USB stick', waiting
    ? 'Still looking for the stick. Try a different USB socket on the computer.'
    : 'The next step shows up by itself.'];
}

// At most one warning at a time, the most important first.
function warning() {
  if (state.badFolder) {
    return ['Tapes can’t be saved in the chosen folder.', 'Choose another folder', window.vhs.chooseFolder];
  }
  if (state.failed) return ['The last recording could not be saved. Please try again.'];
  if (state.blocked.microphone && Date.now() - quietSince > 3000) {
    return ['Windows is blocking the sound. Turn on “Let desktop apps access your microphone”.', 'Open Windows settings', () => window.vhs.openPrivacy('microphone')];
  }
  if (!state.hasSound) {
    return ['There’s no sound yet, because it isn’t clear where the sound comes from.', 'Choose the sound', openSettings];
  }
  if (!state.blank && Date.now() - quietSince > 20000) {
    return ['There’s a picture but no sound. Check the red and white plugs.'];
  }
  if (state.phase === 'ready' && state.hoursLeft !== null && state.hoursLeft < 4) {
    return [`The computer is nearly full. There’s room for about ${lengthInWords(state.hoursLeft * 3600000)} of tape.`];
  }
  if (state.phase === 'ready' && state.rescued.length) {
    return [`The last recording was cut short. What there was is saved as “${fileName(state.rescued[0])}”.`];
  }
  return null;
}

let offered = '';
function offerDevices(names) {
  // Leave the buttons alone unless the list changed, or a slow click gets lost.
  if (offered === names.join('\n')) return;
  offered = names.join('\n');
  $('maybe-choices').replaceChildren(...names.map((name) => {
    const choice = Object.assign(document.createElement('button'), { type: 'button', className: 'quiet', textContent: name });
    choice.addEventListener('click', () => change({ videoName: name }));
    return choice;
  }));
}

function savedMessage({ length, reason }) {
  const long = `The video is ${lengthInWords(length)} long.`;
  return {
    ended: `The tape ended, so recording stopped by itself. ${long}`,
    'nothing-played': `Nothing played for a long time, so recording stopped. ${long}`,
    unplugged: `The USB stick stopped sending the picture, so recording ended early. Check that it is plugged in firmly. ${long}`,
    full: `There was no more room to save, so recording ended early. ${long}`,
  }[reason] || long;
}

function render() {
  if (!state) return;
  const { phase } = state;
  document.body.dataset.phase = phase;
  for (const step of document.querySelectorAll('.step')) {
    step.classList.toggle('current', step.dataset.for.split(' ').includes(phase));
  }

  const [title, text] = searchMessage();
  $('search-title').textContent = title;
  $('search-text').textContent = text;
  show('search-fix', state.problem === 'busy' && state.blocked.camera);
  show('search-steps', !state.problem);
  show('maybe', !state.problem && state.maybe.length > 0);
  offerDevices(state.maybe);

  const recording = phase === 'recording';
  $('record-title').textContent = { ready: 'Ready to record', starting: 'Getting ready…', recording: 'Recording' }[phase] || '';
  show('steps', phase === 'ready');
  show('progress', recording);
  show('start', !recording);
  $('start').disabled = phase !== 'ready';
  if (!recording) show('confirm', false);
  show('stop', recording && $('confirm').hidden);
  show('stop-choice', $('confirm').hidden);
  $('progress-text').textContent = state.played
    ? 'Leave the tape playing. You can do other things in the meantime.'
    : 'Now press Play on the VCR.';
  $('stop-at-end').checked = state.settings.stopAtEnd;

  $('tv-note').textContent = {
    ready: state.blank ? 'Press Play on the VCR to check the picture' : '',
    recording: state.blank && !state.played ? 'Press Play on the VCR' : '',
  }[phase] || '';
  $('listen').textContent = state.settings.listen ? 'Turn speakers off' : 'Turn speakers on';

  if (state.saved) {
    $('saved-title').textContent = 'Saved';
    $('saved-name').textContent = fileName(state.saved.file);
    $('saved-text').textContent = savedMessage(state.saved);
  }
  $('folder').textContent = state.settings.saveFolder;
  tick();
}

// Things that change with time rather than with a new state.
function tick() {
  if (!state) return;
  if (state.phase === 'recording') {
    const seconds = Math.max(0, Math.floor((Date.now() - state.startedAt) / 1000));
    const two = (n) => String(n).padStart(2, '0');
    $('clock').textContent = `${Math.floor(seconds / 3600)}:${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`;
  }
  if (state.phase === 'searching') $('search-text').textContent = searchMessage()[1];
  const current = ['ready', 'recording'].includes(state.phase) ? warning() : null;
  show('warning', Boolean(current));
  if (current) {
    $('warning-text').textContent = current[0];
    $('warning-fix').textContent = current[1] || '';
    show('warning-fix', Boolean(current[1]));
    warningAction = current[2];
  }
}
setInterval(tick, 500);

function receive(next) {
  const before = state ? state.phase : null;
  if (next.phase === 'searching' && before !== 'searching') searchingSince = Date.now();
  if (next.blank || next.phase !== before) quietSince = Date.now();
  // A new tape gets a new label.
  if (before === 'saved' && next.phase !== 'saved') $('name').value = '';
  if (next.phase === 'saved' && before !== 'saved' && stillTakenAt) canvas.drawImage(still, 0, 0);
  if (next.phase === 'starting') stillTakenAt = 0;
  state = next;
  render();
}

/* The picture and sound */

const canvas = $('picture').getContext('2d');
let drawing = false;

// A picture from the tape to show once it is saved, because the very last one
// is usually just the VCR's blue screen.
const still = Object.assign(document.createElement('canvas'), { width: 640, height: 480 });
let stillTakenAt = 0;

window.vhs.onFrame(async (jpeg) => {
  if (drawing) return;
  drawing = true;
  try {
    const image = await createImageBitmap(new Blob([jpeg], { type: 'image/jpeg' }));
    canvas.drawImage(image, 0, 0, 640, 480);
    image.close();
    if (state && state.phase === 'recording' && !state.blank && Date.now() - stillTakenAt > 5000) {
      stillTakenAt = Date.now();
      still.getContext('2d').drawImage(canvas.canvas, 0, 0);
    }
  } finally {
    drawing = false;
  }
});
window.vhs.onSound((samples) => speaker.play(samples));

let meterLevel = 0;
window.vhs.onLevel((level) => {
  if (level > 0.006) quietSince = Date.now();
  meterLevel = Math.max(level, meterLevel * 0.9);
  // Loudness is judged by ear on a decibel scale, from -50 dB to full.
  const share = meterLevel > 0 ? 1 + (20 * Math.log10(meterLevel)) / 50 : 0;
  $('meter').style.transform = `scaleX(${Math.min(1, Math.max(0, share))})`;
});

/* Buttons */

const change = (settings) => window.vhs.setSettings(settings);

$('name').addEventListener('input', (event) => window.vhs.setName(event.target.value));
$('start').addEventListener('click', () => {
  $('start').disabled = true;
  window.vhs.setName($('name').value);
  window.vhs.start();
});
$('stop').addEventListener('click', () => {
  show('confirm', true);
  render();
  $('confirm-keep').focus();
});
$('confirm-keep').addEventListener('click', () => {
  show('confirm', false);
  render();
});
$('confirm-stop').addEventListener('click', () => window.vhs.stop());
$('again').addEventListener('click', () => window.vhs.again());
$('watch-saved').addEventListener('click', () => window.vhs.watchSaved());
$('show-saved').addEventListener('click', () => window.vhs.showSaved());
$('search-fix').addEventListener('click', () => window.vhs.openPrivacy('camera'));
$('warning-fix').addEventListener('click', () => warningAction());
$('listen').addEventListener('click', () => change({ listen: !state.settings.listen }));
$('stop-at-end').addEventListener('change', (event) => change({ stopAtEnd: event.target.checked }));

/* Settings */

function fillChoices(select, names, chosen) {
  const options = [['', 'Find it for me'], ...names.map((name) => [name, name])];
  if (chosen && !names.includes(chosen)) options.push([chosen, `${chosen} (not plugged in)`]);
  select.replaceChildren(...options.map(([value, text]) => new Option(text, value, false, value === (chosen || ''))));
}

async function openSettings() {
  const devices = await window.vhs.devices();
  fillChoices($('video-name'), devices.video, state.settings.videoName);
  fillChoices($('audio-name'), devices.audio, state.settings.audioName);
  $('cable').value = state.settings.cable;
  $('standard').value = state.settings.standard;
  show('cable-setting', state.inputs.length > 1);
  $('report-done').textContent = '';
  $('settings').showModal();
}

$('open-settings').addEventListener('click', openSettings);
$('choose-folder').addEventListener('click', () => window.vhs.chooseFolder());
$('open-folder').addEventListener('click', () => window.vhs.openFolder());
$('video-name').addEventListener('change', (event) => change({ videoName: event.target.value || null }));
$('audio-name').addEventListener('change', (event) => change({ audioName: event.target.value || null }));
$('cable').addEventListener('change', (event) => change({ cable: event.target.value }));
$('standard').addEventListener('change', (event) => change({ standard: event.target.value }));
$('report').addEventListener('click', async () => {
  $('report-done').textContent = 'Writing the report…';
  try {
    await window.vhs.report();
    $('report-done').textContent = 'Saved on the desktop as “VHS Recorder report.txt”.';
  } catch {
    $('report-done').textContent = 'The report could not be saved.';
  }
});

window.vhs.onState(receive);
window.vhs.getState().then(receive);
