# 框选整体拖拽与 Alt 复制

## 架构边界

本域沿用当前无限画布的渲染模型，不引入第二份节点文档或新的全局 props 树。

- `useSelectionDrag`：App 装配边界；组合文档命令、交互 Hook 和连线挂载通知。
- `selectionDragCommands / Duplicate / Geometry`：副本计划、最新文档坐标补丁、ID/参考素材映射、轻重节点分类。
- `useBoxSelectGroupDrag`：51 行 React 生命周期适配，读取已提交的最新绑定，持有项目 lease 和会话身份。
- `selectionDragSession`：输入事务、最后释放坐标、冻结的 XY 换算、补帧取消及幂等收尾。
- `selectionDragInput / BrowserSession`：仅活动拖动注册浏览器监听，管理 live、全局交互标志、失焦和卸载。
- `selectionDragVisuals / Edges`：DOM/连线投影，复用现有组层、Chrome 和 SVG 连线引擎。

生产模块均不超过 100 行。App 本轮由 10,372 行减到 10,239 行；原 735 行 Hook 的职责拆开，而非迁到另一个巨型组件。

## 必须保留的交互契约

1. pointer/mouse move 立即写节点和框选 Chrome，不提交 React 文档；连线按 RAF 合帧。
2. 拖动开始重新测量画布内层比例，整段拖动冻结 XY 换算，释放点优先于上一条 move。
3. 大选区媒体轻节点走组层；文字、Agent 等重节点保持原父级直写。沿用原数量/远距阈值。
4. Alt 从用户看到的 live/DOM 位置复制。清空生成结果和运行态，但保留模型、质量、时长、尺寸及参考条映射。
5. 复制内部连线及与选区相接的外部连线。节点、标记、连线 ID 在 React updater 外生成；回放 updater 不重新分配 ID。
6. 副本保持多选、单选 ID 为 null。显式取消仅撤回移动，保留已经创建的副本，不改变已有产品语义。
7. 释放时先归还节点 DOM 父级，再同步提交坐标，再解除拖态和 Chrome；重复 pointerup/mouseup 只释放一次。
8. blur / pointercancel 使用最后已知坐标收尾；项目替换或卸载取消旧事务，新项目同 ID 节点不能收到旧坐标。
9. 生成/媒体回传字段通过最新文档位置补丁保留，不用拖动开始的整份节点快照覆盖。
10. 保留两帧 + 220ms 的回传保护。settle 仍会核对最终坐标，但相同坐标返回原数组；可取消句柄和项目/会话检查防止旧回写。
11. 被 React 卸载的旧组层节点不在收尾时“复活”。可选 Chrome 缺席不触发高频 DOM 查询。

## 验证记录（2026-09-05）

- `npm test`：297 文件 / 1,829 测试通过（较本轮前增加 52 项）。
- `npm run typecheck` 和 `npm run build:check`：通过。
- 构建 JS 静态导入图：149 个分块，未发现循环。
- 新增 Geometry、Duplicate、Commands、Session、Input、Visuals、BrowserSession、Hook 边界测试；
  扩充共享 live 清理、组层失联节点回归。Hook 单测采用 React 适配 mock，下面的浏览器夹具使用真实 React。
- 自审新增“release 通知内同步替换项目”用例，先复现 live 坐标未清理，再将可取消保护提前安装到 commit 边界；用例修复后通过。
- `tests/browser/selection-drag.html`：真实 React StrictMode / 本域 Hook / DOM / 原生事件监听 / 连线引擎。
  点击按钮发送可重复的浏览器事件，测试内存文档与模拟回传，不调用生成供应商。
  覆盖 1000 次移动零文档提交、回传重挂、释放与 settle、Alt 复制取消、跨项目同 ID 隔离、
  12 媒体 + 1 文本混合组层、失焦和卸载。
- 实际 App 浏览器入口：主界面启动、项目菜单展开/收起正常。

### 验证边界

未完成桌面 exe 的真实手工拖拽/付费模型生成、完整撤销重做端到端或实际项目 FPS 测量。
按 computer-use 技能初始化后，桌面窗口枚举返回：
`failed to launch codex app-server: program not found`。未绕过接口访问桌面或启动生产流程。
浏览器夹具结果不能等同于桌面验收，也不证明帧率已提高。

原有主分块约 3.63 MB，混合静态/动态导入、分块过大与 Browserslist 警告仍在；
本轮不是加载包体积优化。App 原有三处行尾空格保留，未顺手格式化无关代码。

## 下一步

1. 从 App 抽出历史素材 drop（当前约 300 行）：解析拖入数据、素材解析/恢复、节点创建与布局提交分别负责，
   复用项目 lease；优先覆盖拖放落点、图片/视频、异步素材返回及项目切换。
2. 抽出 Lightbox 关闭、发送到画布和相关媒体操作，复用上述素材落画布命令，而不是重复添加 App 回调。
3. 在真实大项目记录节点/选区变更的 React 提交与帧时间，再缩小文档更新订阅范围；
   未测量前不以文件变小推断掉帧问题已经解决。
