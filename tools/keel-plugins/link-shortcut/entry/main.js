// Cover for Windows internet shortcuts written by the link-collection sync:
//
//   [InternetShortcut]
//   URL=https://...
//   [KeelLink]
//   Cover=data:image/webp;base64,....
//
// The thumbnail and the viewer preview both use the embedded cover.
const MAX_READ_BYTES = 512 * 1024;
const COVER_PATTERN = /^Cover=data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)\s*$/imu;

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/**
 * File bytes as a Latin-1 string. The restricted runtime may lack atob and
 * TextDecoder; the cover line is plain ASCII, so a byte-wise decode suffices.
 */
function decodeText(base64) {
  const clean = base64.replace(/[^A-Za-z0-9+/]/gu, '');
  const parts = [];
  let chunk = '';
  for (let index = 0; index + 1 < clean.length; index += 4) {
    const a = BASE64_ALPHABET.indexOf(clean[index]);
    const b = BASE64_ALPHABET.indexOf(clean[index + 1]);
    const c = index + 2 < clean.length ? BASE64_ALPHABET.indexOf(clean[index + 2]) : -1;
    const d = index + 3 < clean.length ? BASE64_ALPHABET.indexOf(clean[index + 3]) : -1;
    chunk += String.fromCharCode((a << 2) | (b >> 4));
    if (c >= 0) chunk += String.fromCharCode(((b & 15) << 4) | (c >> 2));
    if (d >= 0) chunk += String.fromCharCode(((c & 3) << 6) | d);
    if (chunk.length > 8192) { parts.push(chunk); chunk = ''; }
  }
  parts.push(chunk);
  return parts.join('');
}

function coverFromShortcut(text) {
  const match = COVER_PATTERN.exec(text);
  return match ? { mimeType: match[1], bytesBase64: match[2] } : null;
}

async function coversFor(keel, batch) {
  const results = [];
  for (const asset of batch) {
    try {
      const content = await keel.assets.readContent(asset.assetId, { maxBytes: MAX_READ_BYTES });
      const media = coverFromShortcut(decodeText(content.dataBase64));
      if (media) results.push({ assetId: asset.assetId, media });
    } catch (error) {
      keel.console.log('link-shortcut: cover read failed', { assetId: asset.assetId, error: String(error) });
    }
  }
  return results;
}

async function setup(keel) {
  keel.providers.register('thumbnail', { id: 'url-thumbnail', compute: (batch) => coversFor(keel, batch) });
  keel.providers.register('preview', { id: 'url-preview', compute: (batch) => coversFor(keel, batch) });
}

async function dispose() {}

void setup;
void dispose;
