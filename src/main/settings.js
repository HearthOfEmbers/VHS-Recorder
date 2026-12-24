'use strict';

const fs = require('node:fs');
const path = require('node:path');

class Settings {
  constructor(file, defaults) {
    this.file = file;
    let saved = {};
    try {
      saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      // First run, or a damaged file: start from the defaults.
    }
    this.values = { ...defaults };
    for (const key of Object.keys(defaults)) if (key in saved) this.values[key] = saved[key];
  }

  update(changes) {
    for (const key of Object.keys(changes)) {
      if (key in this.values) this.values[key] = changes[key];
    }
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.values, null, 2));
  }
}

module.exports = { Settings };
