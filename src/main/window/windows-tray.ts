import { app, Menu, Tray, type BrowserWindow } from "electron";

import { appIconImage } from "../app/app-icon";
import type { AppLocale } from "../../shared/native-dialog-i18n";

type WindowsTrayOptions = {
  getMainWindow: () => BrowserWindow | undefined;
  onQuit: () => void;
  locale: AppLocale;
  /** Floating ball show/hide check item; omitted when there is no ball. */
  floatingBall?: { isVisible: () => boolean; setVisible: (visible: boolean) => void };
};

export type WindowsTrayController = {
  updateLocale: (locale: AppLocale) => void;
  /** Rebuild the menu after the floating ball was shown or hidden elsewhere. */
  refresh: () => void;
  destroy: () => void;
};

function restoreMainWindow(getMainWindow: WindowsTrayOptions["getMainWindow"]): void {
  const window = getMainWindow();
  if (!window || window.isDestroyed()) return;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

function menuLabels(locale: AppLocale): { show: string; ball: string; quit: string } {
  return locale === "zh-CN"
    ? { show: "显示 Keel", ball: "显示悬浮球", quit: "退出 Keel" }
    : { show: "Show Keel", ball: "Show floating ball", quit: "Quit Keel" };
}

/**
 * Windows-only notification-area integration. With "close to tray" on, closing
 * the custom caption hides the window, and this menu shows it again or
 * explicitly quits the process. By default closing hides to the tray. Portable Electron apps support Tray just like
 * installed apps; no installer registration is required.
 */
export function createWindowsTray(
  options: WindowsTrayOptions,
): WindowsTrayController | undefined {
  if (process.platform !== "win32") return undefined;
  const image = appIconImage();
  if (!image) return undefined;

  const tray = new Tray(image.resize({ width: 16, height: 16 }));
  tray.setToolTip("Keel");

  let currentLocale = options.locale;
  const rebuildMenu = (locale: AppLocale): void => {
    currentLocale = locale;
    const labels = menuLabels(locale);
    const ball = options.floatingBall;
    tray.setContextMenu(
      Menu.buildFromTemplate([
        {
          label: labels.show,
          click: () => restoreMainWindow(options.getMainWindow),
        },
        ...(ball
          ? [{
              label: labels.ball,
              type: "checkbox" as const,
              checked: ball.isVisible(),
              click: (item: { checked: boolean }) => ball.setVisible(item.checked),
            }]
          : []),
        { type: "separator" },
        { label: labels.quit, click: options.onQuit },
      ]),
    );
  };

  tray.on("click", () => restoreMainWindow(options.getMainWindow));
  tray.on("double-click", () => restoreMainWindow(options.getMainWindow));
  rebuildMenu(options.locale);

  return {
    updateLocale: rebuildMenu,
    refresh: () => rebuildMenu(currentLocale),
    destroy: () => tray.destroy(),
  };
}

export function requestWindowsTrayQuit(): void {
  app.quit();
}
