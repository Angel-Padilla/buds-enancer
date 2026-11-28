const PCM16_HEADER_BYTES = 44;
const STEREO_FRAME_BYTES = 4;
const WAV_FORMAT_ERROR = 'Choose a mono or stereo PCM WAV (16-bit or 24-bit, 16–96 kHz).';

export function createStereoPcm16Wave(sampleRate, frames) {
  const dataBytes = frames * STEREO_FRAME_BYTES;
  const bytes = new Uint8Array(PCM16_HEADER_BYTES + dataBytes);
  const header = dataView(bytes);

  writeTag(bytes, 0, 'RIFF');
  header.setUint32(4, bytes.length - 8, true);
  writeTag(bytes, 8, 'WAVE');
  writeTag(bytes, 12, 'fmt ');
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true); // Linear PCM.
  header.setUint16(22, 2, true);
  header.setUint32(24, sampleRate, true);
  header.setUint32(28, sampleRate * STEREO_FRAME_BYTES, true);
  header.setUint16(32, STEREO_FRAME_BYTES, true);
  header.setUint16(34, 16, true);
  writeTag(bytes, 36, 'data');
  header.setUint32(40, dataBytes, true);

  return { bytes, samples: new DataView(bytes.buffer, PCM16_HEADER_BYTES) };
}

export async function readWaveExcerpt(handle, maxSeconds) {
  const header = await readAt(handle, 0, 12);
  if (tag(header) !== 'RIFF' || tag(header, 8) !== 'WAVE') {
    throw new Error(WAV_FORMAT_ERROR);
  }

  const end = dataView(header).getUint32(4, true) + 8;
  if (end > handle.size) throw new Error('The WAV file is incomplete.');

  let format;
  let data;
  for (let offset = 12; offset + 8 <= end && !(format && data);) {
    const chunk = await readAt(handle, offset, 8);
    const size = dataView(chunk).getUint32(4, true);
    const start = offset + 8;
    if (start + size > end) throw new Error('The WAV file has an invalid chunk.');
    if (tag(chunk) === 'fmt ') {
      format = parseFormat(await readAt(handle, start, Math.min(size, 40)));
    } else if (tag(chunk) === 'data') {
      data = { start, size };
    }
    offset = start + size + (size % 2);
  }
  if (!format || !data) throw new Error(WAV_FORMAT_ERROR);

  const frames = Math.min(Math.floor(data.size / format.frameBytes), format.sampleRate * maxSeconds);
  if (frames === 0) throw new Error('The WAV file contains no audio.');

  const bytes = await readAt(handle, data.start, frames * format.frameBytes);
  const pcm = dataView(bytes);
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  const readSample = format.sampleBytes === 2
    ? (offset) => pcm.getInt16(offset, true) / 32768
    : (offset) => ((bytes[offset] << 8) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 24)) / 2147483648;

  for (let frame = 0; frame < frames; frame++) {
    const offset = frame * format.frameBytes;
    left[frame] = readSample(offset);
    right[frame] = format.channels === 1 ? left[frame] : readSample(offset + format.sampleBytes);
  }
  return { sampleRate: format.sampleRate, left, right };
}

function parseFormat(bytes) {
  if (bytes.length < 16) throw new Error(WAV_FORMAT_ERROR);
  const format = dataView(bytes);
  const code = format.getUint16(0, true);
  const channels = format.getUint16(2, true);
  const sampleRate = format.getUint32(4, true);
  const frameBytes = format.getUint16(12, true);
  const bits = format.getUint16(14, true);
  const sampleBytes = bits / 8;
  // WAVE_FORMAT_EXTENSIBLE with the PCM subtype GUID.
  const pcmGuid = [1, 0, 0, 0, 0, 0, 16, 0, 128, 0, 0, 170, 0, 56, 155, 113];
  const isPcm = code === 1 || (code === 0xfffe && bytes.length === 40
    && format.getUint16(16, true) >= 22
    && pcmGuid.every((byte, index) => byte === bytes[24 + index]));
  if (!isPcm || ![1, 2].includes(channels) || ![16, 24].includes(bits)
    || sampleRate < 16_000 || sampleRate > 96_000 || frameBytes !== channels * sampleBytes) {
    throw new Error(WAV_FORMAT_ERROR);
  }
  return { channels, sampleRate, frameBytes, sampleBytes };
}

async function readAt(handle, offset, size) {
  handle.offset = offset;
  const bytes = await handle.readBytes(size);
  if (bytes.length !== size) throw new Error('The WAV file is incomplete.');
  return bytes;
}

function dataView(bytes) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function tag(bytes, start = 0) {
  return String.fromCharCode(...bytes.subarray(start, start + 4));
}

function writeTag(bytes, offset, value) {
  for (let i = 0; i < value.length; i++) {
    bytes[offset + i] = value.charCodeAt(i);
  }
}
