import type { Rect } from "./arrange";
import type { Screen } from "./state";

export interface Placement {
  device: string;
  origin: { x: number; y: number };
  scale: number;
}

export type ProjectionEvent =
  | { type: "update"; placements: Placement[] }
  | { type: "linger" }
  | { type: "close" };

type SendProjection = (
  gesture: number,
  placements: Placement[],
  affected: Array<{ device: string; display: string }>,
  ended: boolean,
) => Promise<unknown>;

let serial = Date.now() * 1000;

/**
 * Computes device placements across all known screens (including hidden or
 * unmodified siblings), overriding any screen present in `preview`.
 */
export function placementsFromScreens(allScreens: Screen[], preview?: Record<string, Rect>): Placement[] {
  const devices = [...new Set(allScreens.map((screen) => screen.key.device))];
  const result: Placement[] = [];
  for (const device of devices) {
    const source = allScreens.find((screen) => screen.key.device === device);
    if (!source) continue;
    const key = `${source.key.device}:${source.key.display}`;
    const rect = preview?.[key] ?? {
      x: source.origin.x,
      y: source.origin.y,
      w: source.size.w,
      h: source.size.h,
    };
    const nativeW = source.display?.bounds?.w || source.size.w || 1;
    const nativeX = source.display?.bounds?.x ?? 0;
    const nativeY = source.display?.bounds?.y ?? 0;
    const scale = rect.w / nativeW;
    if (!Number.isFinite(scale) || scale <= 0) continue;
    result.push({
      device,
      origin: {
        x: rect.x - nativeX * scale,
        y: rect.y - nativeY * scale,
      },
      scale,
    });
  }
  return result;
}

/**
 * Coalesces layout projection preview frames into one in-flight IPC call at a
 * time, heartbeats every 500 ms while a screen is held, lingers 1200 ms after
 * release (matching the original Tauri Arrangement behavior), and never writes
 * persistent layout state.
 */
export class LayoutProjectionPreview {
  private gesture = 0;
  private releaseTimer: ReturnType<typeof setTimeout> | undefined;
  private latest: Placement[] | null = null;
  private pending: { gesture: number; placements: Placement[]; ended: boolean } | null = null;
  private busy = false;
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(private send: SendProjection) {}

  get lingering(): boolean {
    return this.releaseTimer !== undefined;
  }

  update(placements: Placement[]): void {
    if (!placements.length) return;
    if (this.releaseTimer !== undefined) {
      clearTimeout(this.releaseTimer);
      this.releaseTimer = undefined;
    }
    if (!this.gesture) {
      this.gesture = ++serial;
      this.timer = setInterval(() => {
        if (this.latest) this.enqueue(this.latest, false);
      }, 500);
    }
    this.latest = placements;
    this.enqueue(placements, false);
  }

  linger(delayMs = 1200): void {
    if (!this.gesture) return;
    if (this.releaseTimer !== undefined) clearTimeout(this.releaseTimer);
    this.releaseTimer = setTimeout(() => {
      this.releaseTimer = undefined;
      this.end();
    }, delayMs);
  }

  end(): void {
    if (this.lingering || !this.gesture) return;
    if (this.timer !== undefined) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
    this.enqueue([], true);
    this.gesture = 0;
    this.latest = null;
  }

  close(): void {
    if (this.releaseTimer !== undefined) {
      clearTimeout(this.releaseTimer);
      this.releaseTimer = undefined;
    }
    this.end();
  }

  private enqueue(placements: Placement[], ended: boolean): void {
    this.pending = { gesture: this.gesture, placements, ended };
    void this.flush();
  }

  private async flush(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      while (this.pending) {
        const frame = this.pending;
        this.pending = null;
        await this.send(frame.gesture, frame.placements, [], frame.ended).catch(() => undefined);
      }
    } finally {
      this.busy = false;
    }
  }
}
