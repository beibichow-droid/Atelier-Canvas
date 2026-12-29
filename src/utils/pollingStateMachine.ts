/**
 * 轮询状态机 - 使用状态机模式替代递归轮询
 * 完全不同于原有的递归 setTimeout 方式
 */

export type PollingState = 'idle' | 'polling' | 'completed' | 'failed' | 'timeout';

export interface PollingConfig {
  pollUrl: string;
  headers: Record<string, string>;
  maxAttempts: number;
  timeoutMs: number;
  intervalStrategy: IntervalStrategy;
}

export interface IntervalStrategy {
  calculate(attempt: number, lastProgress: number): number;
}

export interface PollingResult<T = unknown> {
  state: PollingState;
  data?: T;
  error?: Error;
  attempts: number;
  elapsedMs: number;
}

/**
 * 自适应间隔策略
 */
export class AdaptiveIntervalStrategy implements IntervalStrategy {
  constructor(
    private baseInterval: number = 1000,
    private maxInterval: number = 5000,
    private growthFactor: number = 1.2
  ) {}
  
  calculate(attempt: number, lastProgress: number): number {
    // 根据进度动态调整间隔
    const progressFactor = lastProgress > 0 ? (100 - lastProgress) / 100 : 1;
    const attemptInterval = Math.min(
      this.baseInterval * Math.pow(this.growthFactor, attempt),
      this.maxInterval
    );
    
    return attemptInterval * progressFactor;
  }
}

/**
 * 分段间隔策略
 */
export class TieredIntervalStrategy implements IntervalStrategy {
  constructor(
    private tiers: Array<{ maxAttempts: number; interval: number }>
  ) {}
  
  calculate(attempt: number): number {
    for (const tier of this.tiers) {
      if (attempt < tier.maxAttempts) {
        return tier.interval;
      }
    }
    return this.tiers[this.tiers.length - 1].interval;
  }
}

/**
 * 轮询状态机
 */
export class PollingStateMachine<T = unknown> {
  private state: PollingState = 'idle';
  private attempts = 0;
  private startTime = 0;
  private abortController?: AbortController;
  private stateHandlers = new Map<PollingState, () => Promise<void>>();
  
  constructor(
    private config: PollingConfig,
    private statusParser: (data: unknown) => { status: string; progress: number; result?: T },
    private onProgress?: (progress: number, attempt: number) => void
  ) {
    this.initializeHandlers();
  }
  
  /**
   * 初始化状态处理器
   */
  private initializeHandlers(): void {
    this.stateHandlers.set('idle', async () => {
      this.transition('polling');
    });
    
    this.stateHandlers.set('polling', async () => {
      await this.executePoll();
    });
    
    this.stateHandlers.set('completed', async () => {
      // 终止状态，不做任何操作
    });
    
    this.stateHandlers.set('failed', async () => {
      // 终止状态，不做任何操作
    });
    
    this.stateHandlers.set('timeout', async () => {
      // 终止状态，不做任何操作
    });
  }
  
  /**
   * 启动轮询
   */
  async start(): Promise<PollingResult<T>> {
    this.state = 'idle';
    this.attempts = 0;
    this.startTime = Date.now();
    this.abortController = new AbortController();
    
    return this.run();
  }
  
  /**
   * 停止轮询
   */
  stop(): void {
    this.abortController?.abort();
    if (this.state === 'polling') {
      this.transition('failed');
    }
  }
  
  /**
   * 运行状态机
   */
  private async run(): Promise<PollingResult<T>> {
    while (!this.isTerminalState()) {
      const handler = this.stateHandlers.get(this.state);
      if (handler) {
        try {
          await handler();
        } catch (error) {
          console.error(`Error in state ${this.state}:`, error);
          this.transition('failed');
        }
      }
    }
    
    return this.buildResult();
  }
  
  /**
   * 执行单次轮询
   */
  private async executePoll(): Promise<void> {
    this.attempts++;
    
    // 检查超时
    const elapsed = Date.now() - this.startTime;
    if (elapsed > this.config.timeoutMs) {
      this.transition('timeout');
      return;
    }
    
    // 检查最大尝试次数
    if (this.attempts > this.config.maxAttempts) {
      this.transition('timeout');
      return;
    }
    
    try {
      const response = await fetch(this.config.pollUrl, {
        headers: this.config.headers,
        signal: this.abortController?.signal
      });
      
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      
      const data = await response.json();
      const parsed = this.statusParser(data);
      
      // 更新进度
      this.onProgress?.(parsed.progress, this.attempts);
      
      // 根据状态转换
      if (parsed.status === 'completed' || parsed.status === 'success') {
        this.transition('completed', parsed.result);
        return;
      } else if (parsed.status === 'failed' || parsed.status === 'error') {
        this.transition('failed', new Error('Task failed'));
        return;
      }
      
      // 继续轮询
      const interval = this.config.intervalStrategy.calculate(this.attempts, parsed.progress);
      await this.sleep(interval);
      
      // 保持在 polling 状态
      this.transition('polling');
      
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        this.transition('failed');
      } else {
        // 网络错误，继续重试
        const interval = this.config.intervalStrategy.calculate(this.attempts, 0);
        await this.sleep(interval);
        this.transition('polling');
      }
    }
  }
  
  /**
   * 状态转换
   */
  private transition(newState: PollingState, data?: T | Error): void {
    console.log(`[PollingStateMachine] ${this.state} -> ${newState}`);
    this.state = newState;
    
    if (newState === 'completed' && data) {
      (this as any).resultData = data;
    } else if (newState === 'failed' && data instanceof Error) {
      (this as any).resultError = data;
    }
  }
  
  /**
   * 是否为终止状态
   */
  private isTerminalState(): boolean {
    return ['completed', 'failed', 'timeout'].includes(this.state);
  }
  
  /**
   * 构建结果
   */
  private buildResult(): PollingResult<T> {
    return {
      state: this.state,
      data: (this as any).resultData,
      error: (this as any).resultError,
      attempts: this.attempts,
      elapsedMs: Date.now() - this.startTime
    };
  }
  
  /**
   * 睡眠
   */
  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

/**
 * 创建图片生成轮询器
 */
export function createImagePollingMachine<T>(
  pollUrl: string,
  headers: Record<string, string>,
  statusParser: (data: unknown) => { status: string; progress: number; result?: T },
  onProgress?: (progress: number, attempt: number) => void
): PollingStateMachine<T> {
  const strategy = new TieredIntervalStrategy([
    { maxAttempts: 20, interval: 800 },
    { maxAttempts: 50, interval: 1500 },
    { maxAttempts: Infinity, interval: 3000 }
  ]);
  
  return new PollingStateMachine({
    pollUrl,
    headers,
    maxAttempts: 200,
    timeoutMs: 1600000, // 26分钟
    intervalStrategy: strategy
  }, statusParser, onProgress);
}

/**
 * 创建视频生成轮询器
 */
export function createVideoPollingMachine<T>(
  pollUrl: string,
  headers: Record<string, string>,
  statusParser: (data: unknown) => { status: string; progress: number; result?: T },
  onProgress?: (progress: number, attempt: number) => void
): PollingStateMachine<T> {
  const strategy = new TieredIntervalStrategy([
    { maxAttempts: 15, interval: 2000 },
    { maxAttempts: 45, interval: 3000 },
    { maxAttempts: Infinity, interval: 5000 }
  ]);
  
  return new PollingStateMachine({
    pollUrl,
    headers,
    maxAttempts: 200,
    timeoutMs: 1600000,
    intervalStrategy: strategy
  }, statusParser, onProgress);
}
