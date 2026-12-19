import {execFile} from 'node:child_process';
import fs from 'node:fs/promises';
import {promisify} from 'node:util';
import type {MediaAssetType} from '../../src/types/media';

const execFileAsync = promisify(execFile);

export interface MediaProbeResult {
  durationSeconds?: number;
  width?: number;
  height?: number;
  codec?: string;
}

interface FfprobeStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  duration?: string;
}

interface FfprobeOutput {
  streams?: FfprobeStream[];
  format?: {
    duration?: string;
  };
}

function parsePngDimensions(buf: Buffer): {width: number; height: number} | null {
  if (buf.length < 24) return null;
  if (buf.readUInt32BE(0) !== 0x89504e47) return null;
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

function parseGifDimensions(buf: Buffer): {width: number; height: number} | null {
  if (buf.length < 10) return null;
  const header = buf.subarray(0, 6).toString('ascii');
  if (header !== 'GIF87a' && header !== 'GIF89a') return null;
  return {
    width: buf.readUInt16LE(6),
    height: buf.readUInt16LE(8),
  };
}

function parseWebpDimensions(buf: Buffer): {width: number; height: number} | null {
  if (buf.length < 30) return null;
  if (buf.subarray(0, 4).toString('ascii') !== 'RIFF') return null;
  if (buf.subarray(8, 12).toString('ascii') !== 'WEBP') return null;

  const chunk = buf.subarray(12, 16).toString('ascii');
  if (chunk === 'VP8 ' && buf.length >= 30) {
    return {
      width: buf.readUInt16LE(26) & 0x3fff,
      height: buf.readUInt16LE(28) & 0x3fff,
    };
  }
  if (chunk === 'VP8L' && buf.length >= 25) {
    const bits = buf.readUInt32LE(21);
    return {
      width: (bits & 0x3fff) + 1,
      height: ((bits >> 14) & 0x3fff) + 1,
    };
  }
  if (chunk === 'VP8X' && buf.length >= 30) {
    const w = (buf[24] | (buf[25] << 8) | (buf[26] << 16)) + 1;
    const h = (buf[27] | (buf[28] << 8) | (buf[29] << 16)) + 1;
    return {width: w, height: h};
  }
  return null;
}

function parseJpegDimensions(buf: Buffer): {width: number; height: number} | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 4 < buf.length) {
    if (buf[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = buf[offset + 1];
    if (marker === 0xd8 || marker === 0xd9) {
      offset += 2;
      continue;
    }
    if (offset + 4 >= buf.length) break;
    const segLen = buf.readUInt16BE(offset + 2);
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSof && offset + 9 <= buf.length) {
      return {
        height: buf.readUInt16BE(offset + 5),
        width: buf.readUInt16BE(offset + 7),
      };
    }
    if (segLen < 2) break;
    offset += 2 + segLen;
  }
  return null;
}

async function probeImageFallback(filePath: string): Promise<MediaProbeResult> {
  try {
    const fd = await fs.open(filePath, 'r');
    try {
      const buf = Buffer.alloc(65536);
      const {bytesRead} = await fd.read(buf, 0, buf.length, 0);
      const slice = buf.subarray(0, bytesRead);
      const dims =
        parsePngDimensions(slice) ??
        parseGifDimensions(slice) ??
        parseWebpDimensions(slice) ??
        parseJpegDimensions(slice);
      if (dims && dims.width > 0 && dims.height > 0) {
        return {width: dims.width, height: dims.height};
      }
    } finally {
      await fd.close();
    }
  } catch {
    // Ignore image header fallback errors
  }
  return {};
}

export async function probeMediaFile(
  filePath: string,
  assetType: MediaAssetType,
): Promise<MediaProbeResult> {
  try {
    const {stdout} = await execFileAsync(
      'ffprobe',
      [
        '-v',
        'quiet',
        '-print_format',
        'json',
        '-show_format',
        '-show_streams',
        filePath,
      ],
      {timeout: 5000, maxBuffer: 1024 * 1024},
    );

    const parsed = JSON.parse(stdout) as FfprobeOutput;
    const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
    const videoStream = streams.find((s) => s.codec_type === 'video');
    const audioStream = streams.find((s) => s.codec_type === 'audio');
    const primaryStream = assetType === 'audio' ? audioStream : videoStream ?? audioStream;

    const rawDuration =
      parsed.format?.duration ?? primaryStream?.duration ?? videoStream?.duration;
    const parsedDuration = rawDuration !== undefined ? Number(rawDuration) : NaN;
    const durationSeconds =
      assetType !== 'image' && Number.isFinite(parsedDuration) && parsedDuration > 0
        ? Number(parsedDuration.toFixed(3))
        : undefined;

    const width =
      videoStream?.width && videoStream.width > 0 ? Math.trunc(videoStream.width) : undefined;
    const height =
      videoStream?.height && videoStream.height > 0 ? Math.trunc(videoStream.height) : undefined;
    const codec = primaryStream?.codec_name;

    if (assetType === 'image' && (!width || !height)) {
      const fallbackDims = await probeImageFallback(filePath);
      return {
        width: fallbackDims.width,
        height: fallbackDims.height,
        codec,
      };
    }

    return {durationSeconds, width, height, codec};
  } catch {
    // ffprobe is optional; fallback gracefully
    if (assetType === 'image') {
      return probeImageFallback(filePath);
    }
    return {};
  }
}
