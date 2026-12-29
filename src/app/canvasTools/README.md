# 画布工具事件路由

canvasToolPointerDown 只做按下事件的工具仲裁，App 提供现有控制器能力；不保存节点、笔迹、选区、视口或拖动草稿。

保留处理顺序：结束项目名称编辑 → 数位笔兼容鼠标去重 → 非左键交回画布 → 聚焦改图分析边界 → 涂鸦框选/绘制 → 文本创建 → 普通画布操作。

画笔与橡皮允许经过节点表面，但不接管按钮、输入框、菜单或连接点；涂鸦框选避开节点；文字只在背景创建。画笔采样、文字拖动与松手仍由原 window 控制器负责，没有新增监听或逐帧 React 状态。

canvasToolPointerContinuation 接管 App 的 move/up 工具仲裁。平移时跳过 HUD 与普通 canvas move；连线绕过平移拦截，尚未挂载 window 监听的框选仍可更新。活动的涂鸦框选、画笔与文字草稿由各自 window 监听拥有采样；mouseup 按选区、画笔、文字优先级完成，空闲状态交回原画布回调。既有 DOM transform、rAF 和节点拖拽流程没有搬进路由。

canvasIdlePointerMove 处理空闲移动：先检查窗口拖动和平移，再调用原移动处理器，之后判断是否进入热交互。普通空闲移动只更新客户端坐标 ref，只有启用批量连线候选时才换算世界坐标。App 原气泡状态没有渲染消费者，对应定时器及双击清理接线已删除；可见的 CanvasEmptyState 欢迎界面保留，独立 CanvasBlessingPopups 组件未删除。

useConnectionBoundary 管理连线活动期间的窗口/文档监听，connectionBoundary 不依赖 React。内部松手、菜单自身松手、固定菜单与窗口离开例外沿用原规则；只在活动开始/结束时订阅或取消，通过已提交的最新菜单与 cancel 回调读取交互状态，不因菜单变化重复注册全局监听。App 仍拥有取消命令本身及连线状态，不在 Hook 中维护第二份。

验证：9 项 down 路由单测、12 项 move/up 单测、7 项空闲移动单测、8 项连线边界单测；真实 DOM 路由测试，以及已有 text-tool/doodle-tool 浏览器回归。edit-layer-history 页面验证 100 次普通移动不换算坐标；edit-layer-panel 页面验证真实 window 松手、菜单例外、blur、停止与 StrictMode 卸载清理。这不是大画布 FPS 测量。
