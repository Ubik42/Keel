import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { BrowserWindow, ipcMain, Menu, screen, type IpcMainEvent } from 'electron';

import { appIconImage } from '../app/app-icon';
import type { AppLocale } from '../../shared/native-dialog-i18n';
import {
  floatingBallActionSchema,
  floatingBallImportResultSchema,
  type FloatingBallFeedback,
  type FloatingBallImportRequest,
} from '../../shared/floating-ball';
import {
  FLOATING_BALL_ACTION_CHANNEL,
  FLOATING_BALL_FEEDBACK_CHANNEL,
  FLOATING_BALL_REQUEST_CHANNEL,
  FLOATING_BALL_RESULT_CHANNEL,
} from '../../shared/protocol/channels';
import { sendToLiveWebContents } from './web-contents-send';

const BALL_SIZE = 60;
const SETTINGS_FILE = 'floating-ball.json';
/** A request the main window never answers (renderer reload) stops showing busy. */
const RESULT_TIMEOUT_MS = 120_000;
/** ok / error feedback returns to idle after this long. */
const FEEDBACK_HOLD_MS = 4_000;

type FloatingBallSettings = { visible: boolean; x?: number; y?: number };

export type FloatingBallOptions = {
  userDataPath: string;
  preloadPath: string;
  getMainWindow: () => BrowserWindow | undefined;
  getLocale: () => AppLocale;
  readClipboardFilePaths: () => string[];
  /** Called when the ball is shown or hidden from its own menu (tray check state). */
  onVisibilityChanged: () => void;
  logError: (scope: string, error: unknown) => void;
};

export type FloatingBallController = {
  isVisible: () => boolean;
  setVisible: (visible: boolean) => void;
  destroy: () => void;
};

function labels(locale: AppLocale) {
  return locale === 'zh-CN'
    ? {
        tooltip: '把图片或视频拖到这里，导入到当月文件夹（年/月）\n左键双击：导入剪贴板里的图片\n右键：菜单',
        pasteClipboard: '导入剪贴板图片',
        showKeel: '显示 Keel',
        hide: '隐藏悬浮球',
        busy: '正在导入…',
        noWindow: 'Keel 主窗口还没有准备好。',
        timeout: '没有收到导入结果，请在 Keel 中查看。',
        dropInvalid: '只能拖入本机文件。',
      }
    : {
        tooltip: 'Drop images or videos here to import them into the folder for this month (year/month)\nDouble click: import the clipboard image\nRight click: menu',
        pasteClipboard: 'Import clipboard image',
        showKeel: 'Show Keel',
        hide: 'Hide floating ball',
        busy: 'Importing…',
        noWindow: 'The Keel main window is not ready yet.',
        timeout: 'No import result arrived; check Keel.',
        dropInvalid: 'Only local files can be dropped.',
      };
}

function readSettings(filePath: string): FloatingBallSettings {
  try {
    const value = JSON.parse(readFileSync(filePath, 'utf8')) as Partial<FloatingBallSettings>;
    return {
      visible: value.visible !== false,
      ...(Number.isFinite(value.x) && Number.isFinite(value.y) ? { x: Math.round(value.x!), y: Math.round(value.y!) } : {}),
    };
  } catch {
    return { visible: true };
  }
}

/** A saved position on a display that still exists; otherwise near the primary display's bottom right. */
function initialPosition(settings: FloatingBallSettings): { x: number; y: number } {
  if (settings.x !== undefined && settings.y !== undefined) {
    const center = { x: settings.x + BALL_SIZE / 2, y: settings.y + BALL_SIZE / 2 };
    const area = screen.getDisplayNearestPoint(center).workArea;
    if (center.x >= area.x && center.x <= area.x + area.width && center.y >= area.y && center.y <= area.y + area.height) {
      return { x: settings.x, y: settings.y };
    }
  }
  const area = screen.getPrimaryDisplay().workArea;
  return { x: area.x + area.width - BALL_SIZE - 32, y: area.y + area.height - BALL_SIZE - 160 };
}

function ballPage(iconDataUrl: string, tooltip: string): string {
  const html = `<!doctype html>
<html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>Keel</title>
<style>
html, body { margin: 0; width: 100%; height: 100%; overflow: hidden; background: transparent; user-select: none; }
#ball { position: absolute; inset: 6px; border-radius: 50%; display: grid; place-items: center; cursor: pointer;
  background: radial-gradient(circle at 35% 30%, #3a4150, #1c2028); box-shadow: 0 2px 8px rgba(0,0,0,.45), inset 0 0 0 2px rgba(255,255,255,.14);
  transition: transform .15s ease, box-shadow .15s ease; }
#ball img { width: 28px; height: 28px; pointer-events: none; }
#ball.drag-over { transform: scale(1.12); box-shadow: 0 2px 10px rgba(0,0,0,.5), inset 0 0 0 3px #6ea8ff; }
#ball.busy { box-shadow: 0 2px 8px rgba(0,0,0,.45), inset 0 0 0 3px #6ea8ff; animation: pulse 1s ease-in-out infinite; }
#ball.ok { box-shadow: 0 2px 8px rgba(0,0,0,.45), inset 0 0 0 3px #3ccf7a; }
#ball.attention { box-shadow: 0 2px 8px rgba(0,0,0,.45), inset 0 0 0 3px #f0b429; }
#ball.error { box-shadow: 0 2px 8px rgba(0,0,0,.45), inset 0 0 0 3px #ff5c5c; animation: shake .35s ease; }
#badge { position: absolute; right: 2px; bottom: 2px; min-width: 18px; height: 18px; padding: 0 4px; box-sizing: border-box; border-radius: 9px;
  font: 700 11px/18px "Segoe UI", sans-serif; text-align: center; color: #fff; background: #3ccf7a; display: none; pointer-events: none; }
#badge.attention { background: #f0b429; color: #1d2024; } #badge.error { background: #ff5c5c; }
@keyframes pulse { 50% { transform: scale(.93); } }
@keyframes shake { 25% { transform: translateX(-3px); } 75% { transform: translateX(3px); } }
</style></head>
<body><div id="ball" title="${tooltip.replaceAll('"', '&quot;')}"><img alt="" src="${iconDataUrl}"></div><div id="badge"></div>
<script>
const api = window.keelFloatingBall;
const ball = document.getElementById('ball');
const badge = document.getElementById('badge');
const tooltip = ball.title;
let depth = 0, press = null, moved = false, clearTimer = 0;
const hasFiles = (event) => Array.from(event.dataTransfer?.types ?? []).includes('Files');
window.addEventListener('dragenter', (event) => { event.preventDefault(); depth += 1; if (hasFiles(event)) ball.classList.add('drag-over'); });
window.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (depth === 0) ball.classList.remove('drag-over'); });
window.addEventListener('dragover', (event) => { event.preventDefault(); if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'; });
window.addEventListener('drop', (event) => {
  event.preventDefault(); depth = 0; ball.classList.remove('drag-over');
  const files = Array.from(event.dataTransfer?.files ?? []);
  if (files.length > 0) api.drop(files); else api.send({ kind: 'drop-invalid' });
});
ball.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  press = { x: event.screenX, y: event.screenY }; moved = false; ball.setPointerCapture(event.pointerId);
});
ball.addEventListener('pointermove', (event) => {
  if (!press) return;
  const dx = event.screenX - press.x, dy = event.screenY - press.y;
  if (!moved && Math.hypot(dx, dy) < 4) return;
  if (!moved) { moved = true; api.send({ kind: 'drag-start' }); }
  api.send({ kind: 'drag-move', dx, dy });
});
ball.addEventListener('pointerup', (event) => {
  if (!press || event.button !== 0) return;
  press = null;
  if (moved) api.send({ kind: 'drag-end' });
});
ball.addEventListener('dblclick', () => api.send({ kind: 'double-click' }));
ball.addEventListener('contextmenu', (event) => { event.preventDefault(); api.send({ kind: 'menu' }); });
api.onFeedback((feedback) => {
  clearTimeout(clearTimer);
  ball.className = feedback.state;
  ball.title = feedback.message ? feedback.message + '\\n\\n' + tooltip : tooltip;
  badge.className = feedback.state;
  badge.textContent = feedback.state === 'ok' ? '+' + (feedback.count ?? '') : feedback.state === 'busy' ? '' : '!';
  badge.style.display = feedback.state === 'busy' ? 'none' : 'block';
  if (feedback.state !== 'busy') clearTimer = setTimeout(() => { ball.className = ''; badge.style.display = 'none'; }, ${FEEDBACK_HOLD_MS});
});
</script></body></html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

/**
 * Windows floating ball. Files dropped on it, or the clipboard on a left
 * click, go to the main window, which imports them into the year/month
 * folder of today with the normal import flow (conflict dialogs, undo, reveal).
 */
export function createFloatingBall(options: FloatingBallOptions): FloatingBallController {
  const settingsPath = path.join(options.userDataPath, SETTINGS_FILE);
  let settings = readSettings(settingsPath);
  let window: BrowserWindow | undefined;
  let dragOrigin: { x: number; y: number } | undefined;
  const pending = new Map<string, NodeJS.Timeout>();

  const saveSettings = (): void => {
    try {
      writeFileSync(settingsPath, `${JSON.stringify(settings)}\n`, 'utf8');
    } catch (error) {
      options.logError('floating-ball.settings', error);
    }
  };

  const feedback = (value: FloatingBallFeedback): void => {
    sendToLiveWebContents(window?.webContents, FLOATING_BALL_FEEDBACK_CHANNEL, value);
  };

  const showMainWindow = (): void => {
    const main = options.getMainWindow();
    if (!main || main.isDestroyed()) return;
    if (main.isMinimized()) main.restore();
    main.show();
    main.focus();
  };

  const sendImport = (kind: FloatingBallImportRequest['kind'], paths: string[]): void => {
    const text = labels(options.getLocale());
    const main = options.getMainWindow();
    const requestId = randomUUID();
    const request: FloatingBallImportRequest = { requestId, kind, count: paths.length };
    if (!main || main.isDestroyed() || !sendToLiveWebContents(main.webContents, FLOATING_BALL_REQUEST_CHANNEL, request, paths)) {
      feedback({ state: 'error', message: text.noWindow });
      return;
    }
    feedback({ state: 'busy', message: text.busy });
    pending.set(requestId, setTimeout(() => {
      pending.delete(requestId);
      feedback({ state: 'error', message: text.timeout });
    }, RESULT_TIMEOUT_MS));
  };

  const showMenu = (): void => {
    if (!window || window.isDestroyed()) return;
    const text = labels(options.getLocale());
    Menu.buildFromTemplate([
      { label: text.pasteClipboard, click: () => importClipboard() },
      { label: text.showKeel, click: showMainWindow },
      { type: 'separator' },
      { label: text.hide, click: () => { setVisible(false); options.onVisibilityChanged(); } },
    ]).popup({ window });
  };

  /** Files copied in Explorer come first; otherwise the clipboard image. */
  const importClipboard = (): void => {
    let paths: string[] = [];
    try {
      paths = options.readClipboardFilePaths();
    } catch (error) {
      options.logError('floating-ball.clipboard-files', error);
    }
    if (paths.length > 0) sendImport('drop', paths);
    else sendImport('clipboard', []);
  };

  const onAction = (event: IpcMainEvent, payload: unknown): void => {
    if (!window || event.sender !== window.webContents) return;
    const parsed = floatingBallActionSchema.safeParse(payload);
    if (!parsed.success) return;
    const action = parsed.data;
    switch (action.kind) {
      case 'drop':
        sendImport('drop', action.paths);
        return;
      case 'drop-invalid':
        feedback({ state: 'error', message: labels(options.getLocale()).dropInvalid });
        return;
      case 'double-click':
        importClipboard();
        return;
      case 'menu':
        showMenu();
        return;
      case 'drag-start': {
        const [x, y] = window.getPosition();
        dragOrigin = { x: x ?? 0, y: y ?? 0 };
        return;
      }
      case 'drag-move':
        // setBounds with the fixed size: repeated setPosition grows the
        // window under fractional display scaling on Windows.
        if (dragOrigin) window.setBounds({ x: Math.round(dragOrigin.x + action.dx), y: Math.round(dragOrigin.y + action.dy), width: BALL_SIZE, height: BALL_SIZE });
        return;
      case 'drag-end': {
        dragOrigin = undefined;
        const [x, y] = window.getPosition();
        settings = { ...settings, x: x ?? 0, y: y ?? 0 };
        saveSettings();
        return;
      }
    }
  };

  const onResult = (event: IpcMainEvent, payload: unknown): void => {
    const main = options.getMainWindow();
    if (!main || event.sender !== main.webContents) return;
    const parsed = floatingBallImportResultSchema.safeParse(payload);
    if (!parsed.success) return;
    const result = parsed.data;
    const timer = pending.get(result.requestId);
    if (!timer) return;
    clearTimeout(timer);
    pending.delete(result.requestId);
    feedback({
      state: result.status,
      message: result.message,
      ...(result.count === undefined ? {} : { count: result.count }),
    });
    // Conflicts and other decisions are answered in the main window.
    if (result.status === 'attention') showMainWindow();
  };

  ipcMain.on(FLOATING_BALL_ACTION_CHANNEL, onAction);
  ipcMain.on(FLOATING_BALL_RESULT_CHANNEL, onResult);

  const open = (): void => {
    if (window && !window.isDestroyed()) {
      window.showInactive();
      return;
    }
    const position = initialPosition(settings);
    const created = new BrowserWindow({
      width: BALL_SIZE,
      height: BALL_SIZE,
      minWidth: BALL_SIZE,
      minHeight: BALL_SIZE,
      maxWidth: BALL_SIZE,
      maxHeight: BALL_SIZE,
      x: position.x,
      y: position.y,
      frame: false,
      transparent: true,
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: false,
      focusable: true,
      show: false,
      title: 'Keel',
      webPreferences: {
        preload: options.preloadPath,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        spellcheck: false,
      },
    });
    window = created;
    created.setAlwaysOnTop(true, 'floating');
    created.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    // Dropped files would otherwise navigate the window to the file.
    created.webContents.on('will-navigate', (event) => event.preventDefault());
    created.once('ready-to-show', () => created.showInactive());
    created.on('closed', () => {
      if (window === created) window = undefined;
    });
    const icon = appIconImage();
    const iconUrl = icon ? icon.resize({ width: 56, height: 56 }).toDataURL() : '';
    void created.loadURL(ballPage(iconUrl, labels(options.getLocale()).tooltip)).catch((error: unknown) => {
      options.logError('floating-ball.load', error);
    });
  };

  const setVisible = (visible: boolean): void => {
    settings = { ...settings, visible };
    saveSettings();
    if (visible) open();
    else if (window && !window.isDestroyed()) window.close();
  };

  if (settings.visible) open();

  return {
    isVisible: () => settings.visible,
    setVisible,
    destroy: () => {
      ipcMain.removeListener(FLOATING_BALL_ACTION_CHANNEL, onAction);
      ipcMain.removeListener(FLOATING_BALL_RESULT_CHANNEL, onResult);
      for (const timer of pending.values()) clearTimeout(timer);
      pending.clear();
      if (window && !window.isDestroyed()) window.destroy();
      window = undefined;
    },
  };
}
