import { contextBridge, ipcRenderer, webUtils } from 'electron';

import { FLOATING_BALL_ACTION_CHANNEL, FLOATING_BALL_FEEDBACK_CHANNEL } from '../shared/protocol/channels';
import type { FloatingBallAction, FloatingBallFeedback } from '../shared/floating-ball';

/** Narrow bridge for the floating ball window only. */
const floatingBall = Object.freeze({
  send(action: Exclude<FloatingBallAction, { kind: 'drop' }>): void {
    ipcRenderer.send(FLOATING_BALL_ACTION_CHANNEL, action);
  },
  drop(files: File[]): void {
    const paths = files.map((file) => webUtils.getPathForFile(file)).filter((value) => value.length > 0);
    ipcRenderer.send(FLOATING_BALL_ACTION_CHANNEL, paths.length > 0 ? { kind: 'drop', paths } : { kind: 'drop-invalid' });
  },
  onFeedback(listener: (feedback: FloatingBallFeedback) => void): void {
    ipcRenderer.on(FLOATING_BALL_FEEDBACK_CHANNEL, (_event, feedback: FloatingBallFeedback) => listener(feedback));
  },
});

contextBridge.exposeInMainWorld('keelFloatingBall', floatingBall);
