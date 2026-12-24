'use strict';
// Runs one ffmpeg process and turns its output into events:
//   frame  a JPEG picture for the preview
//   sound  a chunk of 16-bit stereo sound at 48 kHz
//   exit   the process ended

const { spawn } = require('node:child_process');
const { EventEmitter } = require('node:events');

const START_OF_JPEG = Buffer.from([0xff, 0xd8]);
const END_OF_JPEG = Buffer.from([0xff, 0xd9]);

class JpegSplitter {
  constructor(onFrame) {
    this.onFrame = onFrame;
    this.rest = Buffer.alloc(0);
  }

  push(chunk) {
    // Only the last byte of what was already searched can be half a marker.
    let from = Math.max(0, this.rest.length - 1);
    let data = this.rest.length ? Buffer.concat([this.rest, chunk]) : chunk;
    for (;;) {
      const end = data.indexOf(END_OF_JPEG, from);
      if (end < 0) break;
      const start = data.indexOf(START_OF_JPEG);
      if (start >= 0 && start < end) this.onFrame(data.subarray(start, end + 2));
      data = data.subarray(end + 2);
      from = 0;
    }
    this.rest = data;
  }
}

class Capture extends EventEmitter {
  constructor(ffmpeg, args) {
    super();
    this.frames = 0;
    this.log = [];
    this.stopping = false;
    this.exited = false;

    this.process = spawn(ffmpeg, args, { stdio: ['pipe', 'pipe', 'pipe', 'pipe'], windowsHide: true });
    const splitter = new JpegSplitter((jpeg) => {
      this.frames += 1;
      this.emit('frame', jpeg);
    });
    this.process.stdout.on('data', (chunk) => splitter.push(chunk));
    this.process.stdio[3].on('data', (chunk) => this.emit('sound', chunk));
    this.process.stderr.setEncoding('utf8');
    this.process.stderr.on('data', (text) => {
      this.log.push(...text.split(/\r?\n/).filter(Boolean));
      if (this.log.length > 200) this.log.splice(0, this.log.length - 200);
    });
    // Writing to a process that has just ended is not worth crashing over.
    for (const pipe of [this.process.stdin, this.process.stdio[3]]) pipe.on('error', () => {});

    this.finished = new Promise((resolve) => {
      const done = (code) => {
        if (this.exited) return;
        this.exited = true;
        resolve(code);
        this.emit('exit', code);
      };
      this.process.on('error', (error) => {
        this.log.push(String(error));
        done(-1);
      });
      this.process.on('close', done);
    });
  }

  // Asks ffmpeg to finish the file properly, and only forces it if it hangs.
  async stop(patienceMs = 5000) {
    if (!this.exited && !this.stopping) {
      this.stopping = true;
      this.process.stdin.write('q');
      this.killTimer = setTimeout(() => this.process.kill('SIGKILL'), patienceMs);
    }
    const code = await this.finished;
    clearTimeout(this.killTimer);
    return code;
  }
}

function runFfmpeg(ffmpeg, args, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    let text = '';
    const child = spawn(ffmpeg, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => { text += chunk; });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', () => {
      clearTimeout(timer);
      resolve(text);
    });
  });
}

module.exports = { Capture, JpegSplitter, runFfmpeg };
