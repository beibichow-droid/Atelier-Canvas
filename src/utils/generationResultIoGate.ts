import { isCanvasViewInteracting } from './canvasDragState';

export interface GenerationResultIoGateConfig {
  maxConcurrent: number;
  minStartGapMs: number;
  pauseRetryMs?: number;
  shouldPause?: () => boolean;
  /** 交互标志卡住时仍放行，避免本地落盘/预览永远等松手 */
  maxPauseMs?: number;
}

interface QueuedResultIo<T> {
  operation: (release: () => void) => Promise<T>;
  resolve: (value: T | PromiseLike<T>) => void;
  reject: (reason?: unknown) => void;
  detachAbort?: () => void;
  /** 越大越优先；同优先级 FIFO */
  priority: number;
  seq: number;
}

/**
 * Limits heavy result materialization (remote probes, OSS transfers, poster
 * extraction and WebView fallback decoding). Remote generation jobs are not
 * counted here; only their local completion work is queued.
 */
export class GenerationResultIoGate {
  private readonly maxConcurrent: number;
  private readonly minStartGapMs: number;
  private readonly pauseRetryMs: number;
  private readonly shouldPause: () => boolean;
  private readonly maxPauseMs: number;
  private readonly queue: Array<QueuedResultIo<unknown>> = [];
  private activeCount = 0;
  private lastStartedAt = Number.NEGATIVE_INFINITY;
  private drainTimer: ReturnType<typeof setTimeout> | null = null;
  private pausedSince: number | null = null;
  private enqueueSeq = 0;

  constructor(config: GenerationResultIoGateConfig) {
    this.maxConcurrent = Math.max(1, Math.floor(config.maxConcurrent));
    this.minStartGapMs = Math.max(0, Math.floor(config.minStartGapMs));
    this.pauseRetryMs = Math.max(16, Math.floor(config.pauseRetryMs ?? 80));
    this.shouldPause = config.shouldPause ?? (() => false);
    this.maxPauseMs = Math.max(0, Math.floor(config.maxPauseMs ?? 12_000));
  }

  /**
   * operation 可调用 release() 提前归还并发槽：重活（解码/缩略图）结束后，剩余纯网络尾段
   * （如原图上传）不再占槽，避免批量任务排队等前一张原图传完。
   */
  run<T>(operation: (release: () => void) => Promise<T>, signal?: AbortSignal, priority = 0): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      signal?.throwIfAborted();
      const queued = {
        operation, resolve, reject,
        priority: Number.isFinite(priority) ? priority : 0,
        seq: this.enqueueSeq++,
      } as QueuedResultIo<unknown>;
      if (signal) {
        const abort = () => {
          const index = this.queue.indexOf(queued);
          if (index < 0) return;
          this.queue.splice(index, 1);
          queued.detachAbort?.();
          reject(signal.reason);
          if (this.queue.length === 0 && this.drainTimer !== null) {
            clearTimeout(this.drainTimer);
            this.drainTimer = null;
            this.pausedSince = null;
          }
        };
        signal.addEventListener('abort', abort, { once: true });
        queued.detachAbort = () => signal.removeEventListener('abort', abort);
      }
      this.queue.push(queued);
      // 高优先级插到队前（稳定：同优先级按 seq）
      this.queue.sort((a, b) => b.priority - a.priority || a.seq - b.seq);
      this.drain();
    });
  }

  /** 提升尚未开工的排队任务优先级（视口节点后来才知高优时用）。 */
  bumpPriority(match: (queued: { priority: number }) => boolean, priority: number): void {
    let changed = false;
    for (const item of this.queue) {
      if (match(item) && priority > item.priority) {
        item.priority = priority;
        changed = true;
      }
    }
    if (changed) {
      this.queue.sort((a, b) => b.priority - a.priority || a.seq - b.seq);
      this.drain();
    }
  }

  getStatus(): { active: number; queued: number } {
    return { active: this.activeCount, queued: this.queue.length };
  }

  private scheduleDrain(delayMs: number): void {
    if (this.drainTimer !== null) return;
    this.drainTimer = setTimeout(() => {
      this.drainTimer = null;
      this.drain();
    }, Math.max(0, delayMs));
  }

  private drain = (): void => {
    if (this.queue.length === 0 || this.activeCount >= this.maxConcurrent) return;
    if (this.shouldPause()) {
      this.pausedSince ??= Date.now();
      if (this.maxPauseMs <= 0 || Date.now() - this.pausedSince < this.maxPauseMs) {
        this.scheduleDrain(this.pauseRetryMs);
        return;
      }
    }
    this.pausedSince = null;

    while (this.activeCount < this.maxConcurrent && this.queue.length > 0) {
      const waitMs = Math.max(0, this.lastStartedAt + this.minStartGapMs - Date.now());
      if (waitMs > 0) {
        this.scheduleDrain(waitMs);
        return;
      }

      const queued = this.queue.shift()!;
      // Cancellation only removes pending work; an active disk write must finish.
      queued.detachAbort?.();
      this.activeCount += 1;
      this.lastStartedAt = Date.now();
      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        this.activeCount -= 1;
        this.drain();
      };
      let running: Promise<unknown>;
      try {
        running = queued.operation(release);
      } catch (error) {
        running = Promise.reject(error);
      }
      void running.then(queued.resolve, queued.reject).finally(release);

      if (this.minStartGapMs > 0 && this.queue.length > 0) {
        this.scheduleDrain(this.minStartGapMs);
        return;
      }
    }
  };
}

export const generationResultIoGate = new GenerationResultIoGate({
  maxConcurrent: 2,
  minStartGapMs: 40,
  pauseRetryMs: 80,
  maxPauseMs: 12_000,
  shouldPause: isCanvasViewInteracting,
});
