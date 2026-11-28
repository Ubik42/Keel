import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import path from 'node:path';

/**
 * Built-in covers for web shortcuts (`.url`).
 *
 * A shortcut may carry its card image as a data URI in a `[KeelLink]` section
 * (written by the link-collection sync):
 *
 *   [InternetShortcut]
 *   URL=https://example.com/
 *   [KeelLink]
 *   Cover=data:image/webp;base64,...
 *
 * The worker publishes it like a provider thumbnail; shortcuts without a cover
 * keep the generic card.
 */
export const WEB_SHORTCUT_EXTENSIONS: ReadonlySet<string> = new Set(['url']);
export const WEB_SHORTCUT_COVER_PROVIDER_ID = 'keel-web-shortcut-cover';

const MAX_SHORTCUT_BYTES = 1024 * 1024;
const MAX_COVER_BYTES = 256 * 1024;
const COVER_PATTERN = /^Cover=data:(image\/(?:webp|png|jpeg|gif|avif));base64,([A-Za-z0-9+/=]+)\s*$/imu;

export function isWebShortcutPath(relativePath: string): boolean {
  return WEB_SHORTCUT_EXTENSIONS.has(path.extname(relativePath).slice(1).toLowerCase());
}

export function webShortcutCoverFromText(text: string): { mimeType: string; bytesBase64: string } | null {
  const match = COVER_PATTERN.exec(text);
  if (!match) return null;
  const bytesBase64 = match[2]!;
  const byteLength = Math.floor((bytesBase64.length * 3) / 4);
  if (byteLength === 0 || byteLength > MAX_COVER_BYTES) return null;
  return { mimeType: match[1]!, bytesBase64 };
}

/** Read a bounded shortcut file; null when it is too large, unreadable or has no cover. */
export function readWebShortcutCover(filePath: string): { mimeType: string; bytesBase64: string } | null {
  let fd: number | undefined;
  try {
    fd = openSync(filePath, 'r');
    const size = fstatSync(fd).size;
    if (size <= 0 || size > MAX_SHORTCUT_BYTES) return null;
    const buffer = Buffer.alloc(size);
    let offset = 0;
    while (offset < size) {
      const read = readSync(fd, buffer, offset, size - offset, offset);
      if (read <= 0) break;
      offset += read;
    }
    return webShortcutCoverFromText(buffer.toString('latin1', 0, offset));
  } catch {
    return null;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}
