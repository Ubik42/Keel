/* global console */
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
const BASE64_VALUE = (() => {
  const table = new Array(128).fill(-1);
  for (let index = 0; index < BASE64_ALPHABET.length; index += 1) table[BASE64_ALPHABET.charCodeAt(index)] = index;
  return table;
})();

/**
 * File bytes as a Latin-1 string. The restricted runtime may lack atob and
 * TextDecoder; the cover line is plain ASCII, so a byte-wise decode suffices.
 * Table lookups keep it cheap: QuickJS time counts against the plugin.
 */
function decodeText(base64) {
  const parts = [];
  let chunk = [];
  let buffer = 0;
  let bits = 0;
  for (let index = 0; index < base64.length; index += 1) {
    const code = base64.charCodeAt(index);
    const value = code < 128 ? BASE64_VALUE[code] : -1;
    if (value < 0) continue;
    buffer = ((buffer << 6) | value) & 0xffffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      chunk.push((buffer >> bits) & 0xff);
      if (chunk.length === 4096) { parts.push(String.fromCharCode.apply(null, chunk)); chunk = []; }
    }
  }
  if (chunk.length) parts.push(String.fromCharCode.apply(null, chunk));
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
      const dataBase64 = content && (content.dataBase64 ?? (content.content && content.content.dataBase64));
      if (typeof dataBase64 !== 'string') throw new Error(`unexpected readContent result: ${Object.keys(content || {}).join(',')}`);
      const media = coverFromShortcut(decodeText(dataBase64));
      if (media) results.push({ assetId: asset.assetId, media });
    } catch (error) {
      // The guest has a global console (flushed to the Keel log when the
      // instance stops); a throw here would fail the whole batch.
      try { console.log(`link-shortcut: cover failed for ${asset.assetId}: ${String(error && error.message || error)}`); } catch { /* ignore */ }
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
