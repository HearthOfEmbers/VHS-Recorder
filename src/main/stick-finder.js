'use strict';
// Looks for the capture stick on Windows and lists the ways to open it.

const { runFfmpeg } = require('./capture');
const { parseDeviceList, parseVideoOptions, pickAudio, pickVideo, possibleSticks } = require('./devices');
const { stickSources } = require('./ffmpeg-args');

class StickFinder {
  constructor(ffmpeg) {
    this.ffmpeg = ffmpeg;
    this.optionsFor = new Map();
  }

  async list() {
    this.listText = await runFfmpeg(this.ffmpeg, ['-hide_banner', '-list_devices', 'true', '-f', 'dshow', '-i', 'dummy']);
    return parseDeviceList(this.listText);
  }

  async describe(kind, device) {
    return runFfmpeg(this.ffmpeg, ['-hide_banner', '-f', 'dshow', '-list_options', 'true', '-i', `${kind}=${device.id || device.name}`]);
  }

  async find(settings) {
    const devices = await this.list();
    const video = pickVideo(devices, settings.videoName);
    if (!video) {
      this.optionsFor.clear();
      return { video: null, devices, maybe: possibleSticks(devices) };
    }
    const key = video.id || video.name;
    if (!this.optionsFor.has(key)) {
      const options = parseVideoOptions(await this.describe('video', video));
      // An empty answer usually means the stick is still waking up.
      if (options.formats.length) this.optionsFor.set(key, options);
    }
    const options = this.optionsFor.get(key) || { formats: [], inputs: [] };
    const audio = pickAudio(devices, video, settings.audioName);
    return { video, audio, devices, options, sources: stickSources({ video, audio, options, settings }) };
  }

  // Everything worth knowing when a stick doesn't work on someone's computer.
  async report() {
    const devices = await this.list();
    const parts = [this.listText];
    for (const kind of ['video', 'audio']) {
      for (const device of devices[kind]) parts.push(`--- ${kind}: ${device.name}`, await this.describe(kind, device));
    }
    return parts.join('\n');
  }
}

module.exports = { StickFinder };
