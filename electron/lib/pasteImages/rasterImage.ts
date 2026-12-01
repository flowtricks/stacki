// What pasted bytes really are. The kind is told from the bytes alone, never from a name or a content type, and only
// the raster formats a browser shows and Astro's build reads are taken. SVG is never one of them: it can carry script.
// A file whose header does not give a size is refused, since it would fail the site's build.

export type RasterKind = 'png' | 'jpg' | 'gif' | 'webp' | 'avif';

export function rasterKind(bytes: Buffer): RasterKind | undefined {
  if (isPng(bytes)) {
    return 'png';
  }
  if (isJpeg(bytes)) {
    return 'jpg';
  }
  if (isGif(bytes)) {
    return 'gif';
  }
  if (isWebp(bytes)) {
    return 'webp';
  }
  return isAvif(bytes) ? 'avif' : undefined;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function isPng(bytes: Buffer): boolean {
  if (bytes.length < 45 || !bytes.subarray(0, 8).equals(PNG_SIGNATURE) || bytes.toString('latin1', 12, 16) !== 'IHDR') {
    return false;
  }
  // A whole file ends with its end chunk; one cut short in transfer does not.
  return bytes.readUInt32BE(16) > 0 && bytes.readUInt32BE(20) > 0 && bytes.includes('IEND', Math.max(0, bytes.length - 4_096), 'latin1');
}

// The start-of-frame segment is what carries a JPEG's size.
function isJpeg(bytes: Buffer): boolean {
  if (bytes.length < 20 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
    return false;
  }
  let at = 2;
  for (let segment = 0; segment < 10_000 && at + 9 < bytes.length; segment += 1) {
    if (bytes[at] !== 0xff) {
      return false;
    }
    const marker = bytes.readUInt8(at + 1);
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return bytes.readUInt16BE(at + 5) > 0 && bytes.readUInt16BE(at + 7) > 0;
    }
    at += 2 + bytes.readUInt16BE(at + 2);
  }
  return false;
}

function isGif(bytes: Buffer): boolean {
  const magic = bytes.toString('latin1', 0, 6);
  return bytes.length > 13 && (magic === 'GIF87a' || magic === 'GIF89a') && bytes.readUInt16LE(6) > 0 && bytes.readUInt16LE(8) > 0;
}

function isWebp(bytes: Buffer): boolean {
  if (bytes.length < 30 || bytes.toString('latin1', 0, 4) !== 'RIFF' || bytes.toString('latin1', 8, 12) !== 'WEBP') {
    return false;
  }
  return /^VP8[ LX]$/.test(bytes.toString('latin1', 12, 16)) && bytes.readUInt32LE(4) + 8 <= bytes.length + 1;
}

function isAvif(bytes: Buffer): boolean {
  if (bytes.length < 40 || bytes.toString('latin1', 4, 8) !== 'ftyp') {
    return false;
  }
  const size = bytes.readUInt32BE(0);
  if (size < 16 || size > Math.min(bytes.length, 512)) {
    return false;
  }
  return /avi[fs]/.test(bytes.toString('latin1', 8, size)) && bytes.includes('ispe', size, 'latin1');
}
