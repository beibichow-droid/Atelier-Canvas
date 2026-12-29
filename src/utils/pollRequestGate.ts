import { isCanvasViewInteracting } from './canvasDragState';
import { PollRequestStillRunningError, runGenerationPollOperation } from './generationPollRequestLifecycle';

export interface PollRequestGateConfig {
  maxConcurrent: number;
  minStartGapMs: number;
  maxConcurrentWhenBusy?: number;
  minStartGapWhenBusyMs?: number;
  isBusy?: () => boolean;
  /** Optional priority barrier run immediately before a queued request is allowed to start. */
  beforeStart?: () => void | Promise<void>;
}

interface QueuedPollRequest<T> {
  operation: () => Promise<T>;
  resolve: (value: T | PromiseLike<T>) => void;
  reject: (reason?: unknown) => void;
}

/**
 * Limits only the short-lived status requests, not the lifetime of remote jobs.
 * Requests are started FIFO and are also spaced out so a batch cannot hit the
 * network/JSON/UI path in the same frame.
 */
export class PollRequestGate {
  private readonly maxConcurrent: number;
  private readonly minStartGapMs: number;
  private readonly maxConcurrentWhenBusy: number;
  private readonly minStartGapWhenBusyMs: number;
  private readonly isBusy: () => boolean;
  private readonly beforeStart?: () => void | Promise<void>;
  private readonly queue: Array<QueuedPollRequest<unknown>> = [];
  private activeCount = 0;
  private lastStartedAt = Number.NEGATIVE_INFINITY;
  private drainTimer: ReturnType<typeof setTimeout> | null = null;
  private preparingStart = false;
  private hasPreparedStart = false;

  constructor(config: PollRequestGateConfig) {
    this.maxConcurrent = Math.max(1, Math.floor(config.maxConcurrent));
    this.minStartGapMs = Math.max(0, Math.floor(config.minStartGapMs));
    this.maxConcurrentWhenBusy = Math.max(
      1,
      Math.floor(config.maxConcurrentWhenBusy ?? this.maxConcurrent),
    );
    this.minStartGapWhenBusyMs = Math.max(
      0,
      Math.floor(config.minStartGapWhenBusyMs ?? this.minStartGapMs),
    );
    this.isBusy = config.isBusy ?? (() => false);
    this.beforeStart = config.beforeStart;
  }

  run<T>(operation: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.queue.push({ operation, resolve, reject } as QueuedPollRequest<unknown>);
      this.drain();
    });
  }

  getStatus(): { active: number; queued: number } {
    return { active: this.activeCount, queued: this.queue.length };
  }

  private drain = (): void => {
    if (this.drainTimer !== null) {
      clearTimeout(this.drainTimer);
      this.drainTimer = null;
    }

    const busy = this.isBusy();
    const maxConcurrent = busy ? this.maxConcurrentWhenBusy : this.maxConcurrent;
    const minStartGapMs = busy ? this.minStartGapWhenBusyMs : this.minStartGapMs;

    while (this.activeCount < maxConcurrent && this.queue.length > 0) {
      if (this.beforeStart && !this.hasPreparedStart) {
        if (this.preparingStart) return;
        this.preparingStart = true;
        void Promise.resolve()
          .then(() => this.beforeStart?.())
          .then(() => {
            this.preparingStart = false;
            this.hasPreparedStart = true;
            this.drain();
          })
          .catch((error) => {
            this.preparingStart = false;
            this.hasPreparedStart = false;
            this.queue.shift()?.reject(error);
            this.drain();
          });
        return;
      }

      const waitMs = Math.max(0, this.lastStartedAt + minStartGapMs - Date.now());
      if (waitMs > 0) {
        this.drainTimer = setTimeout(this.drain, waitMs);
        return;
      }

      const queued = this.queue.shift()!;
      this.hasPreparedStart = false;
      this.activeCount += 1;
      this.lastStartedAt = Date.now();

      void queued.operation().then(queued.resolve, queued.reject).finally(() => {
        this.activeCount -= 1;
        this.drain();
      });

      // Even when several slots are free, enforce the configured start gap.
      if (minStartGapMs > 0 && this.queue.length > 0) {
        this.drainTimer = setTimeout(this.drain, minStartGapMs);
        return;
      }
    }
  };
}

/**
 * Poll bodies are normally small status payloads. Read them immediately so a
 * completed backend task can enter the frame-staggered terminal queue even
 * while the user is dragging; request concurrency is reduced by the gate.
 */
/**
 * 大响应体的 JSON.parse 放到 Worker：并发任务多时，同一帧可能连续解析多个
 * 数十 KB～数 MB 的状态体（含 base64），主线程会被同步 parse 卡住几十毫秒，
 * 正好和画布平移 rAF 抢线程。小体量仍走同步快路径，零额外开销。
 */
const WORKER_PARSE_THRESHOLD_CHARS = 64 * 1024;

let parseWorker: Worker | null = null;
let parseWorkerFailed = false;
let parseMessageId = 0;
const pendingParses = new Map<number, { resolve: (value: unknown) => void; reject: (error: unknown) => void }>();

function getParseWorker(): Worker | null {
  if (parseWorker || parseWorkerFailed) return parseWorker;
  try {
    const src = `
      self.onmessage = function (e) {
        var id = e.data.id;
        try {
          self.postMessage({ id: id, ok: true, result: JSON.parse(e.data.text) });
        } catch (err) {
          self.postMessage({ id: id, ok: false, error: String((err && err.message) || err) });
        }
      };
    `;
    const url = URL.createObjectURL(new Blob([src], { type: 'application/javascript' }));
    const worker = new Worker(url);
    worker.onmessage = (event: MessageEvent) => {
      const { id, ok, result, error } = event.data as {
        id: number;
        ok: boolean;
        result?: unknown;
        error?: string;
      };
      const item = pendingParses.get(id);
      if (!item) return;
      pendingParses.delete(id);
      if (ok) item.resolve(result);
      else item.reject(new Error(error || 'poll json parse worker failed'));
    };
    worker.onerror = () => {
      // Worker 不可用（CSP 禁止 blob worker 等）：标记失败并清空在途队列，
      // 后续调用回退主线程同步解析。
      parseWorkerFailed = true;
      parseWorker = null;
      for (const item of pendingParses.values()) item.reject(new Error('poll json parse worker error'));
      pendingParses.clear();
    };
    parseWorker = worker;
  } catch {
    parseWorkerFailed = true;
    parseWorker = null;
  }
  return parseWorker;
}

function parseJsonOffMainThread(text: string): Promise<unknown> {
  const worker = getParseWorker();
  if (!worker) return Promise.resolve(JSON.parse(text));
  return new Promise((resolve, reject) => {
    const id = (parseMessageId += 1);
    pendingParses.set(id, { resolve, reject });
    worker.postMessage({ id, text });
  });
}

export async function readGenerationPollJson<T = Record<string, unknown>>(response: Response): Promise<T> {
  const text = await response.text();
  if (!text) return {} as T;
  if (text.length < WORKER_PARSE_THRESHOLD_CHARS) return JSON.parse(text) as T;
  return (await parseJsonOffMainThread(text)) as T;
}

function stableHash(input: string): number {
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Returns a deterministic jittered delay so tests and task timing stay stable. */
export function getStablePollDelay(
  baseMs: number,
  taskKey: string,
  attempt: number,
  jitterRatio = 0.15,
): number {
  const safeBaseMs = Math.max(0, baseMs);
  const safeRatio = Math.min(Math.max(jitterRatio, 0), 0.5);
  if (safeBaseMs === 0 || safeRatio === 0) return Math.round(safeBaseMs);

  const unit = stableHash(`${taskKey}:${attempt}`) / 0xffffffff;
  const factor = 1 + (unit * 2 - 1) * safeRatio;
  return Math.max(0, Math.round(safeBaseMs * factor));
}

export const generationPollRequestGate = new PollRequestGate({
  maxConcurrent: 4,
  minStartGapMs: 80,
  maxConcurrentWhenBusy: 1,
  minStartGapWhenBusyMs: 200,
  isBusy: isCanvasViewInteracting,
});

/** Isolated lane for timed-out / stalled status checks so they cannot fill the fast gate. */
export const generationPollSlowRequestGate = new PollRequestGate({
  maxConcurrent: 1,
  minStartGapMs: 400,
  maxConcurrentWhenBusy: 1,
  minStartGapWhenBusyMs: 600,
  isBusy: isCanvasViewInteracting,
});

export type GenerationPollLane = 'fast' | 'slow';

export const GENERATION_POLL_FAST_QUERY_TIMEOUT_MS = 12_000;
export const GENERATION_POLL_SLOW_QUERY_TIMEOUT_MS = 25_000;

export class GenerationPollQueryTimeoutError extends Error {
  readonly lane: GenerationPollLane;
  readonly timeoutMs: number;

  constructor(lane: GenerationPollLane, timeoutMs: number) {
    super(`generation poll query timeout (${timeoutMs}ms, ${lane})`);
    this.name = 'GenerationPollQueryTimeoutError';
    this.lane = lane;
    this.timeoutMs = timeoutMs;
  }
}

export function isGenerationPollQueryTimeout(error: unknown): error is GenerationPollQueryTimeoutError {
  return error instanceof GenerationPollQueryTimeoutError;
}

export function getGenerationPollQueryTimeoutMs(lane: GenerationPollLane): number {
  return lane === 'slow' ? GENERATION_POLL_SLOW_QUERY_TIMEOUT_MS : GENERATION_POLL_FAST_QUERY_TIMEOUT_MS;
}

export function runGenerationPollRequest<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  lane: GenerationPollLane = 'fast',
  key?: string | object,
): Promise<T> {
  const gate = lane === 'slow' ? generationPollSlowRequestGate : generationPollRequestGate;
  const timeoutMs = getGenerationPollQueryTimeoutMs(lane);
  return gate.run(() =>
    runGenerationPollOperation(operation, timeoutMs, key).catch((error) => {
      if (error instanceof PollRequestStillRunningError || (error instanceof Error && error.message.startsWith('请求超时'))) {
        throw new GenerationPollQueryTimeoutError(lane, timeoutMs);
      }
      throw error;
    }),
  );
}

/** Status-loop helper: query timeout demotes to the slow lane and returns null instead of failing the job. */
export async function runGenerationPollRequestOrDemote<T>(
  lane: { current: GenerationPollLane },
  operation: (signal: AbortSignal) => Promise<T>,
): Promise<T | null> {
  try {
    const value = await runGenerationPollRequest(operation, lane.current, lane);
    lane.current = 'fast';
    return value;
  } catch (error) {
    if (isGenerationPollQueryTimeout(error)) {
      lane.current = 'slow';
      return null;
    }
    throw error;
  }
}
