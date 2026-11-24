import type { KeelFloatingBallApi } from "../../preload/bridge/floating-ball";

/** window.keel.floatingBall, or undefined outside Electron (tests). */
export function floatingBallBridge(): KeelFloatingBallApi | undefined {
  return (window as { keel?: { floatingBall?: KeelFloatingBallApi } }).keel?.floatingBall;
}
