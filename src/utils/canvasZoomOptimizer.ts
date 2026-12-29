/**
 * 画布缩放性能优化器
 * 针对wheel缩放事件的节流、防抖、DOM批处理
 * 目标: 消除缩放掉帧问题
 */

import type { ViewState } from '../types';

interface ZoomOptimizeConfig {
  /** 缩放节流间隔 (ms) */
  throttleMs?: number;
  /** 缩放防抖延迟 (ms) */
  debounceMs?: number;
  /** 缩放灵敏度 */
  zoomSensitivity?: number;
  /** 最小缩放 */
  minZoom?: number;
  /** 最大缩放 */
  maxZoom?: number;
  /** 启用适应性优化 */
  adaptiveMode?: boolean;
}

class CanvasZoomOptimizer {
  private throttleMs: number = 8; // 约120fps
  private debounceMs: number = 50;
  private zoomSensitivity: number = 0.001;
  private minZoom: number = 0.1;
  private maxZoom: number = 3;
  private adaptiveMode: boolean = true;

  // 状态追踪
  private lastZoomTime: number = 0;
  private lastViewState: ViewState | null = null;
  private pendingZoomUpdate: { zoom: number; view: ViewState } | null = null;
  private debounceTimer: number | null = null;
  private isZooming: boolean = false;
  private frameCount: number = 0;
  private lastFrameTime: number = performance.now();

  // RAF优化
  private zoomRAFId: number | null = null;

  // 回调函数
  private onZoomChange: ((view: ViewState) => void) | null = null;

  constructor(config: ZoomOptimizeConfig = {}) {
    this.throttleMs = config.throttleMs ?? this.throttleMs;
    this.debounceMs = config.debounceMs ?? this.debounceMs;
    this.zoomSensitivity = config.zoomSensitivity ?? this.zoomSensitivity;
    this.minZoom = config.minZoom ?? this.minZoom;
    this.maxZoom = config.maxZoom ?? this.maxZoom;
    this.adaptiveMode = config.adaptiveMode ?? this.adaptiveMode;
  }

  /**
   * 注册缩放变化回调
   */
  public setOnZoomChange(callback: (view: ViewState) => void): void {
    this.onZoomChange = callback;
  }

  /**
   * 处理wheel事件 - 核心优化逻辑
   */
  public handleWheelZoom(
    event: WheelEvent,
    currentView: ViewState,
    isZoomLocked: boolean,
    isCtrlKey: boolean  // 【新增】传入ctrlKey状态
  ): ViewState | null {
    if (isZoomLocked) return null;

    // 【修复】只在实际缩放时才preventDefault
    if (isCtrlKey) {
      event.preventDefault();
    } else {
      // 平移操作,不拦截,让浏览器和canvas的平移逻辑正常处理
      return null;
    }

    const now = performance.now();
    const timeSinceLastZoom = now - this.lastZoomTime;

    // 【优化1】事件节流: 确保不超过throttleMs频率
    if (timeSinceLastZoom < this.throttleMs) {
      // 合并多个快速wheel事件,仅保存最后一个deltaY
      if (this.pendingZoomUpdate) {
        this.pendingZoomUpdate.zoom = this._calculateNewZoom(
          this.pendingZoomUpdate.zoom,
          event.deltaY
        );
      } else {
        this.pendingZoomUpdate = {
          zoom: this._calculateNewZoom(currentView.zoom, event.deltaY),
          view: { ...currentView }
        };
      }
      return null; // 返回null表示已节流,由调用方继续使用前一帧的view
    }

    // 【优化2】清理待处理的更新
    if (this.pendingZoomUpdate) {
      const nextZoom = this.pendingZoomUpdate.zoom;
      this.pendingZoomUpdate = null;
      this.lastZoomTime = now;
      this.isZooming = true;

      const nextView: ViewState = {
        ...currentView,
        zoom: nextZoom
      };

      this._scheduleZoomEnd();
      return nextView;
    }

    // 【优化3】正常缩放计算
    const newZoom = this._calculateNewZoom(currentView.zoom, event.deltaY);
    this.lastZoomTime = now;
    this.lastViewState = currentView;
    this.isZooming = true;

    const nextView: ViewState = {
      ...currentView,
      zoom: newZoom
    };

    this._scheduleZoomEnd();
    return nextView;
  }

  /**
   * 缩放结束 - 清理状态
   */
  private _scheduleZoomEnd(): void {
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
    }

    this.debounceTimer = window.setTimeout(() => {
      this.isZooming = false;
      this.debounceTimer = null;
      this.pendingZoomUpdate = null;
    }, this.debounceMs);
  }

  /**
   * 计算新的缩放值
   */
  private _calculateNewZoom(currentZoom: number, deltaY: number): number {
    const factor = 1 + deltaY * this.zoomSensitivity;
    const newZoom = currentZoom * factor;
    return Math.max(this.minZoom, Math.min(this.maxZoom, newZoom));
  }

  /**
   * 获取当前是否正在缩放
   */
  public getIsZooming(): boolean {
    return this.isZooming;
  }

  /**
   * 清理资源
   */
  public destroy(): void {
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.zoomRAFId !== null) {
      cancelAnimationFrame(this.zoomRAFId);
      this.zoomRAFId = null;
    }
    this.onZoomChange = null;
    this.pendingZoomUpdate = null;
    this.lastViewState = null;
  }

  /**
   * 更新配置
   */
  public updateConfig(config: Partial<ZoomOptimizeConfig>): void {
    if (config.throttleMs !== undefined) this.throttleMs = config.throttleMs;
    if (config.debounceMs !== undefined) this.debounceMs = config.debounceMs;
    if (config.zoomSensitivity !== undefined) this.zoomSensitivity = config.zoomSensitivity;
    if (config.minZoom !== undefined) this.minZoom = config.minZoom;
    if (config.maxZoom !== undefined) this.maxZoom = config.maxZoom;
    if (config.adaptiveMode !== undefined) this.adaptiveMode = config.adaptiveMode;
  }

  /**
   * 获取性能指标
   */
  public getMetrics() {
    return {
      isZooming: this.isZooming,
      throttleMs: this.throttleMs,
      debounceMs: this.debounceMs,
      pendingUpdate: this.pendingZoomUpdate !== null,
    };
  }
}

// 单例实例
let instance: CanvasZoomOptimizer | null = null;

/**
 * 获取或创建缩放优化器单例
 */
export function getCanvasZoomOptimizer(config?: ZoomOptimizeConfig): CanvasZoomOptimizer {
  if (!instance) {
    instance = new CanvasZoomOptimizer(config);
  }
  return instance;
}

/**
 * 销毁优化器实例
 */
export function destroyCanvasZoomOptimizer(): void {
  if (instance) {
    instance.destroy();
    instance = null;
  }
}

export default getCanvasZoomOptimizer;
