'use strict';
// Downloads the ffmpeg program that does the actual recording and puts it in
// vendor/<platform>. The builds come from the imageio-ffmpeg packages on PyPI,
// pinned by version and checksum so every build of the app uses the same one.

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const BUILDS = {
  'win32-x64': {
    url: 'https://files.pythonhosted.org/packages/d9/07/73b19acba7237928a8199c5526d9370b842bf51db457c4cbe835d7d2b9cd/imageio_ffmpeg-0.8.2-py3-none-win_amd64.whl',
    sha256: 'c5d528e1daa9c17c71d7a600c31e1a0983ca739a20dd014159b2b7431b0b1ea7',
    output: 'ffmpeg.exe',
  },
  'linux-x64': {
    url: 'https://files.pythonhosted.org/packages/5d/14/3b70aad546d18016d41ab45f41046ea0ab857a9b353fdf12f3f07a7a6f15/imageio_ffmpeg-0.8.2-py3-none-manylinux_2_28_x86_64.whl',
    sha256: '4749aa8d7c46c0c194373e97d0dba0b8cee66cd1c4fcea84a91ac37d46f79dc1',
    output: 'ffmpeg',
  },
};

// A .whl file is a zip. This reads the one entry we need from it.
function unzipEntry(zip, matches) {
  const end = zip.lastIndexOf(Buffer.from('504b0506', 'hex'));
  if (end < 0) throw new Error('Not a zip file');
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  for (let i = 0; i < count; i++) {
    const method = zip.readUInt16LE(at + 10);
    const packedSize = zip.readUInt32LE(at + 20);
    const nameLength = zip.readUInt16LE(at + 28);
    const extraLength = zip.readUInt16LE(at + 30);
    const commentLength = zip.readUInt16LE(at + 32);
    const local = zip.readUInt32LE(at + 42);
    const name = zip.toString('utf8', at + 46, at + 46 + nameLength);
    if (matches(name)) {
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const packed = zip.subarray(start, start + packedSize);
      return method === 0 ? packed : zlib.inflateRawSync(packed);
    }
    at += 46 + nameLength + extraLength + commentLength;
  }
  throw new Error('ffmpeg was not in the download');
}

async function main() {
  const platform = process.argv[2] || `${process.platform}-${process.arch}`;
  const build = BUILDS[platform];
  if (!build) throw new Error(`No ffmpeg build is set up for ${platform}`);

  const folder = path.join(__dirname, '..', 'vendor', platform);
  const target = path.join(folder, build.output);
  const stamp = path.join(folder, 'source.sha256');
  if (fs.existsSync(target) && fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8') === build.sha256) {
    console.log(`ffmpeg is already in ${folder}`);
    return;
  }

  console.log(`Downloading ffmpeg for ${platform}`);
  const response = await fetch(build.url);
  if (!response.ok) throw new Error(`Download failed: ${response.status}`);
  const wheel = Buffer.from(await response.arrayBuffer());
  const sha256 = crypto.createHash('sha256').update(wheel).digest('hex');
  if (sha256 !== build.sha256) throw new Error(`Checksum mismatch: got ${sha256}`);

  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(target, unzipEntry(wheel, (name) => /binaries\/ffmpeg-/.test(name)), { mode: 0o755 });
  fs.copyFileSync(path.join(__dirname, '..', 'build', 'FFMPEG-LICENSE.txt'), path.join(folder, 'FFMPEG-LICENSE.txt'));
  fs.writeFileSync(stamp, build.sha256);
  console.log(`Saved ${target}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
