import { isCanvasViewInteracting } from './canvasDragState';

export type GenerationUiClockCallback = (now: number) => void;

export interface GenerationUiClockConfig {
    tickMs?: number;
    shouldPause?: () => boolean;
}

interface GenerationUiClockEntry {
    intervalMs: number;
    nextDueAt: number;
    callback: GenerationUiClockCallback;
}

/**
 * Shared low-frequency clock for generation-only UI work.
 *
 * It replaces one timer per task/node with one timer for the whole app. While
 * the canvas is being manipulated, due work remains pending and resumes once
 * on the first idle tick instead of building a callback burst.
 */
export class GenerationUiClock {
    private readonly tickMs: number;
    private readonly shouldPause: () => boolean;
    private readonly entries = new Map<number, GenerationUiClockEntry>();
    private timer: ReturnType<typeof setTimeout> | null = null;
    private nextId = 1;

    constructor(config: GenerationUiClockConfig = {}) {
        this.tickMs = Math.max(50, Math.round(config.tickMs ?? 200));
        this.shouldPause = config.shouldPause ?? isCanvasViewInteracting;
    }

    subscribe(intervalMs: number, callback: GenerationUiClockCallback): () => void {
        const id = this.nextId++;
        const safeInterval = Math.max(this.tickMs, Math.round(intervalMs));
        this.entries.set(id, {
            intervalMs: safeInterval,
            nextDueAt: Date.now() + safeInterval,
            callback,
        });
        this.arm();

        return () => {
            this.entries.delete(id);
            if (this.entries.size === 0) this.clearTimer();
        };
    }

    getStatus(): { subscribers: number; timerArmed: boolean } {
        return {
            subscribers: this.entries.size,
            timerArmed: this.timer !== null,
        };
    }

    dispose(): void {
        this.entries.clear();
        this.clearTimer();
    }

    private arm(): void {
        if (this.timer !== null || this.entries.size === 0) return;
        this.timer = setTimeout(this.tick, this.tickMs);
    }

    private clearTimer(): void {
        if (this.timer !== null) clearTimeout(this.timer);
        this.timer = null;
    }

    private tick = (): void => {
        this.timer = null;
        if (this.entries.size === 0) return;

        const now = Date.now();
        if (!this.shouldPause()) {
            for (const entry of [...this.entries.values()]) {
                if (entry.nextDueAt > now) continue;
                // Never replay every missed tick after a long gesture/background
                // pause. Consumers derive their displayed value from `now`.
                entry.nextDueAt = now + entry.intervalMs;
                try {
                    entry.callback(now);
                } catch (error) {
                    console.error('[GenerationUiClock] subscriber failed:', error);
                }
            }
        }

        this.arm();
    };
}

export const generationUiClock = new GenerationUiClock();
