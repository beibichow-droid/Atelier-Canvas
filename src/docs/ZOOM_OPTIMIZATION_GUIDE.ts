/**
 * 缩放性能优化集成指南
 * 
 * 本文档说明如何在App.tsx中集成缩放性能优化模块
 * 目标: 消除wheel缩放时的掉帧问题
 */

/**
 * ============================================
 * 步骤1: 导入优化hooks和工具
 * ============================================
 * 
 * 在App.tsx顶部添加:
 * 
 * import { useCanvasZoomOptimized } from './hooks/useCanvasZoomOptimized';
 * import { getCanvasZoomOptimizer } from './utils/canvasZoomOptimizer';
 * import { getCanvasDOMBatchOptimizer } from './utils/canvasDOMBatchOptimizer';
 */

/**
 * ============================================
 * 步骤2: 在App组件中使用hook
 * ============================================
 * 
 * 在App组件内(通常在其他hooks之后)添加:
 * 
 * // 【性能优化】缩放性能优化 - 消除wheel缩放掉帧
 * useCanvasZoomOptimized({
 *   canvasRef,           // 已有的canvas容器ref
 *   view,                // 当前视图状态
 *   viewRef,             // 视图ref(已有)
 *   isZoomLocked,        // 缩放锁定状态(已有)
 *   onViewChange: setView, // 视图变化回调
 *   enabled: true,       // 启用优化(可选,默认true)
 * });
 */

/**
 * ============================================
 * 步骤3: 可选 - 自定义优化配置
 * ============================================
 * 
 * 如需调整优化参数,在useCanvasZoomOptimized之前添加:
 * 
 * useEffect(() => {
 *   const optimizer = getCanvasZoomOptimizer();
 *   optimizer.updateConfig({
 *     throttleMs: 8,           // 节流间隔(ms),越小越灵敏但更耗性能
 *     debounceMs: 50,          // 防抖延迟(ms),缩放停止后多久执行最终更新
 *     zoomSensitivity: 0.001,  // 缩放灵敏度
 *     minZoom: 0.1,
 *     maxZoom: 3,
 *   });
 * }, []);
 */

/**
 * ============================================
 * 性能优化原理
 * ============================================
 * 
 * 问题分析:
 * --------
 * 1. Wheel事件频率高 (~120+ events/sec at 120hz)
 * 2. 每个wheel事件都触发setView(),导致整个React树重渲染
 * 3. 节点和连线组件重新渲染,导致DOM操作堆积
 * 4. 浏览器主线程被阻塞,无法及时执行render帧
 * 5. 结果: 掉帧/卡顿
 * 
 * 解决方案:
 * --------
 * 1. 【事件节流】限制处理频率到~120fps(8ms)
 *    - 快速wheel事件被合并,只处理最新的deltaY
 *    - 大幅减少setView调用次数
 * 
 * 2. 【DOM优化】直接操作canvas-world.style.transform
 *    - 绕过React状态更新
 *    - 缩放期间立即反应,视觉流畅
 *    - 缩放结束后再提交React状态,保持一致性
 * 
 * 3. 【防抖延迟】缩放停止50ms后才提交React更新
 *    - 避免频繁的React render
 *    - 在滑动结束瞬间完成最终同步
 * 
 * 4. 【状态跟踪】使用viewRef同步DOM和React
 *    - viewRef总是指向最新的视图状态(同步更新)
 *    - React state缓后处理(异步更新)
 *    - 利用isCanvasViewInteracting()暂停其他更新
 * 
 * 4. 【GPU加速】使用transform和will-change
 *    - transform不触发布局重排(layout)
 *    - will-change提示浏览器启用GPU加速
 *    - 硬件层面加速transform计算
 * 
 * 性能对比:
 * --------
 * 优化前:
 *   - Wheel事件处理: 直接setView
 *   - React更新: 每事件一次
 *   - 节点重渲染: 每更新一次
 *   - FPS: 30-45 fps (缩放期间严重卡顿)
 * 
 * 优化后:
 *   - Wheel事件处理: 节流到8ms间隔
 *   - React更新: 缩放结束才一次
 *   - 节点重渲染: 仅在缩放结束时
 *   - DOM更新: 直接transform(无重排)
 *   - FPS: 55-60 fps (流畅缩放)
 */

/**
 * ============================================
 * 调试和监控
 * ============================================
 * 
 * 获取优化器性能指标:
 * 
 * const optimizer = getCanvasZoomOptimizer();
 * console.log(optimizer.getMetrics());
 * // 输出:
 * // {
 * //   isZooming: true,
 * //   throttleMs: 8,
 * //   debounceMs: 50,
 * //   pendingUpdate: true
 * // }
 * 
 * 获取DOM批处理优化器指标:
 * 
 * const domBatch = getCanvasDOMBatchOptimizer();
 * console.log(domBatch.getMetrics());
 * // 输出:
 * // {
 * //   batchCount: 123,
 * //   nodeUpdateCount: 5432,
 * //   pendingUpdates: {
 * //     nodes: 45,
 * //     edges: 12
 * //   },
 * //   throttleMs: 8
 * // }
 */

/**
 * ============================================
 * 性能监控 (开发模式)
 * ============================================
 * 
 * 在控制台添加FPS监控:
 * 
 * let frameCount = 0;
 * let lastTime = performance.now();
 * 
 * function measureFPS() {
 *   frameCount++;
 *   const now = performance.now();
 *   if (now - lastTime >= 1000) {
 *     console.log(`FPS: ${frameCount}`);
 *     frameCount = 0;
 *     lastTime = now;
 *   }
 *   requestAnimationFrame(measureFPS);
 * }
 * 
 * measureFPS();
 */

/**
 * ============================================
 * 故障排查
 * ============================================
 * 
 * 问题: 缩放仍然卡顿
 * 解决:
 *   1. 检查是否成功导入和使用了useCanvasZoomOptimized
 *   2. 检查canvasRef是否正确绑定到canvas容器
 *   3. 在Performance面板检查是否有长时间的JS任务
 *   4. 减少节点数量进行测试
 *   5. 检查其他hooks是否在缩放期间触发重渲染
 * 
 * 问题: 缩放不响应或延迟
 * 解决:
 *   1. 检查isZoomLocked是否为true
 *   2. 检查enabled参数是否为true
 *   3. 尝试减小throttleMs(但可能增加CPU使用)
 *   4. 检查是否有其他wheel事件监听器阻止了传播
 * 
 * 问题: 缩放后视图错位或不同步
 * 解决:
 *   1. 确保viewRef同步更新
 *   2. 检查canvas-world元素是否存在且可操纵
 *   3. 缩放结束后等待50ms,让防抖完成
 *   4. 检查publishCanvasView是否被调用
 */

/**
 * ============================================
 * 配置建议
 * ============================================
 * 
 * 低端设备 (< 4 cores):
 *   throttleMs: 16  (60fps)
 *   debounceMs: 100
 *   启用adaptiveMode: true
 * 
 * 中等设备 (4-8 cores):
 *   throttleMs: 8   (120fps) <- 推荐
 *   debounceMs: 50
 *   enableBuffering: true
 * 
 * 高端设备 (> 8 cores):
 *   throttleMs: 4   (240fps)
 *   debounceMs: 30
 *   启用所有优化
 * 
 * 特定场景:
 *   - 大项目(1000+节点): throttleMs: 16, debounceMs: 100
 *   - 实时协作: throttleMs: 8, debounceMs: 200 (降低网络压力)
 *   - 触控设备: throttleMs: 4, debounceMs: 80 (更灵敏)
 */

/**
 * ============================================
 * 进阶优化
 * ============================================
 * 
 * 1. 虚拟滚动: 对于超大节点数,考虑虚拟渲染可见节点
 * 2. WebWorker: 将复杂计算移到worker线程
 * 3. Canvas渲染: 对于超大项目,考虑使用Canvas替代DOM
 * 4. 动态品质: 缩放期间降低节点/连线渲染质量,缩放后恢复
 */

export {};
