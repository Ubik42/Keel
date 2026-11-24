import { ipcRenderer } from 'electron';

import { FLOATING_BALL_REQUEST_CHANNEL, FLOATING_BALL_RESULT_CHANNEL } from '../../shared/protocol/channels';
import type { FloatingBallImportRequest, FloatingBallImportResult } from '../../shared/floating-ball';

/** Dropped paths stay in the preload; library.importFloatingBallDrop takes them by request id. */
const droppedPaths = new Map<string, string[]>();
const MAX_PENDING = 20;

export function takeFloatingBallDrop(requestId: string): string[] | undefined {
  const paths = droppedPaths.get(requestId);
  droppedPaths.delete(requestId);
  return paths;
}

export type KeelFloatingBallApi = {
  /** An import request from the floating ball; returns an unsubscribe function. */
  onRequest(listener: (request: FloatingBallImportRequest) => void): () => void;
  report(result: FloatingBallImportResult): void;
};

export const floatingBall: KeelFloatingBallApi = Object.freeze({
  onRequest(listener: (request: FloatingBallImportRequest) => void) {
    const handler = (_event: unknown, payload: unknown, paths: unknown) => {
      if (!payload || typeof payload !== 'object') return;
      const { requestId, kind, count } = payload as Record<string, unknown>;
      if (typeof requestId !== 'string' || (kind !== 'drop' && kind !== 'clipboard') || typeof count !== 'number') return;
      if (kind === 'drop') {
        if (!Array.isArray(paths) || !paths.every((entry) => typeof entry === 'string')) return;
        droppedPaths.set(requestId, paths as string[]);
        while (droppedPaths.size > MAX_PENDING) droppedPaths.delete(droppedPaths.keys().next().value!);
      }
      listener({ requestId, kind, count });
    };
    ipcRenderer.on(FLOATING_BALL_REQUEST_CHANNEL, handler);
    return () => ipcRenderer.off(FLOATING_BALL_REQUEST_CHANNEL, handler);
  },
  report(result: FloatingBallImportResult) {
    ipcRenderer.send(FLOATING_BALL_RESULT_CHANNEL, result);
  },
});
