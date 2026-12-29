export type ScheduledPollCallback = () => void | Promise<void>;

interface ScheduledPollEntry {
  key: string;
  dueAt: number;
  order: number;
  callback: ScheduledPollCallback;
}

class ScheduledPollHeap {
  private items: ScheduledPollEntry[] = [];

  get size(): number {
    return this.items.length;
  }

  peek(): ScheduledPollEntry | undefined {
    return this.items[0];
  }

  push(entry: ScheduledPollEntry): void {
    this.items.push(entry);
    this.bubbleUp(this.items.length - 1);
  }

  pop(): ScheduledPollEntry | undefined {
    if (this.items.length === 0) return undefined;
    const first = this.items[0];
    const last = this.items.pop()!;
    if (this.items.length > 0) {
      this.items[0] = last;
      this.bubbleDown(0);
    }
    return first;
  }

  clear(): void {
    this.items = [];
  }

  private comesBefore(left: ScheduledPollEntry, right: ScheduledPollEntry): boolean {
    return left.dueAt < right.dueAt || (left.dueAt === right.dueAt && left.order < right.order);
  }

  private bubbleUp(startIndex: number): void {
    let index = startIndex;
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);
      if (!this.comesBefore(this.items[index], this.items[parent])) return;
      [this.items[index], this.items[parent]] = [this.items[parent], this.items[index]];
      index = parent;
    }
  }

  private bubbleDown(startIndex: number): void {
    let index = startIndex;
    while (true) {
      const left = index * 2 + 1;
      const right = left + 1;
      let earliest = index;
      if (left < this.items.length && this.comesBefore(this.items[left], this.items[earliest])) {
        earliest = left;
      }
      if (right < this.items.length && this.comesBefore(this.items[right], this.items[earliest])) {
        earliest = right;
      }
      if (earliest === index) return;
      [this.items[index], this.items[earliest]] = [this.items[earliest], this.items[index]];
      index = earliest;
    }
  }
}

/**
 * Shared wake-up scheduler for remote status polling.
 *
 * It owns at most one timer. A key can only have one pending callback; scheduling
 * it again replaces the previous due time without needing to mutate heap nodes.
 * Stale heap entries are discarded lazily.
 */
export class PollScheduler {
  private readonly entries = new Map<string, ScheduledPollEntry>();
  private readonly heap = new ScheduledPollHeap();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private nextOrder = 0;
  private paused = false;

  schedule(key: string, delayMs: number, callback: ScheduledPollCallback): void {
    const normalizedKey = String(key);
    const safeDelay = Number.isFinite(delayMs) ? Math.max(0, Math.round(delayMs)) : 0;
    const entry: ScheduledPollEntry = {
      key: normalizedKey,
      dueAt: Date.now() + safeDelay,
      order: this.nextOrder++,
      callback,
    };

    this.entries.set(normalizedKey, entry);
    this.heap.push(entry);
    this.armNextTimer();
  }

  cancel(key: string): boolean {
    const removed = this.entries.delete(String(key));
    if (removed) this.armNextTimer();
    return removed;
  }

  has(key: string): boolean {
    return this.entries.has(String(key));
  }

  /** Moves an already scheduled callback to the front, e.g. to process cancel immediately. */
  wake(key: string): boolean {
    const current = this.entries.get(String(key));
    if (!current) return false;
    this.schedule(current.key, 0, current.callback);
    return true;
  }

  /** Shared-timer replacement for polling loops that are still written as async while/for loops. */
  wait(delayMs: number, signal?: AbortSignal): Promise<void> {
    signal?.throwIfAborted();
    const key = `__poll-wait:${this.nextOrder}`;
    return new Promise<void>((resolve, reject) => {
      const abort = () => { this.cancel(key); reject(signal!.reason); };
      signal?.addEventListener('abort', abort, { once: true });
      this.schedule(key, delayMs, () => {
        signal?.removeEventListener('abort', abort);
        resolve();
      });
    });
  }

  getStatus(): { scheduled: number; timerArmed: boolean; nextDueAt: number | null } {
    const next = this.peekLiveEntry();
    return {
      scheduled: this.entries.size,
      timerArmed: this.timer !== null,
      nextDueAt: next?.dueAt ?? null,
    };
  }

  /** qiaodomayi pauseAllPolling：清定时器、保留 entry，恢复后按原 dueAt 继续。 */
  pause(): void {
    if (this.paused) return;
    this.paused = true;
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  resume(): void {
    if (!this.paused) return;
    this.paused = false;
    this.armNextTimer();
  }

  isPaused(): boolean {
    return this.paused;
  }

  dispose(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.paused = false;
    this.entries.clear();
    this.heap.clear();
  }

  private peekLiveEntry(): ScheduledPollEntry | undefined {
    while (this.heap.size > 0) {
      const candidate = this.heap.peek()!;
      if (this.entries.get(candidate.key) === candidate) return candidate;
      this.heap.pop();
    }
    return undefined;
  }

  private armNextTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.paused) return;

    const next = this.peekLiveEntry();
    if (!next) return;
    this.timer = setTimeout(this.flushDue, Math.max(0, next.dueAt - Date.now()));
  }

  /** 同刻到期的任务分两批唤醒，避免 20 路 poll 同 tick 扫 nodes / 进 gate。 */
  private static readonly MAX_DUE_PER_FLUSH = 2;

  private flushDue = (): void => {
    this.timer = null;
    if (this.paused) return;
    const now = Date.now();
    const due: ScheduledPollEntry[] = [];

    while (due.length < PollScheduler.MAX_DUE_PER_FLUSH) {
      const next = this.peekLiveEntry();
      if (!next || next.dueAt > now) break;
      this.heap.pop();
      if (this.entries.get(next.key) !== next) continue;
      this.entries.delete(next.key);
      due.push(next);
    }

    this.armNextTimer();
    for (const entry of due) {
      void Promise.resolve().then(entry.callback).catch((error) => {
        console.error('[PollScheduler] scheduled poll failed:', { key: entry.key, error });
      });
    }
  };
}

export const generationPollScheduler = new PollScheduler();
