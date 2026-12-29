# 节点渲染接线分域（2026-09-05）

## 本轮落地

- App.tsx：7,888 → 7,830 行，359,884 → 357,693 字节。仍有约 7,800 行，本轮是接线边界第一阶段，不是完成全部 App 拆分。
- CanvasNodeRenderer.tsx：382 → 288 行。运行时类型与发布 Hook 移至 canvasNodeRuntime.ts（93 行），渲染决策及 JSX 正文保持不变。
- CanvasNodeContentServices.ts 定义文档、连线查询、生成、分镜、库、媒体入口、展示、交互八个接口。编译期检查字段完整归属且不重复，沿用 NodeContentProps 的原始类型。
- App 原先显式传入的 111 个内容字段全部迁移；NodeContent 兼容适配只在运行时发布边界进行一次，不在每个节点另建域对象、不克隆文档/集合或包装回调。
- createStoryboardNodeServices 仅投影公开节点命令，不传入 useStoryboard 的轮询器和任务 Map，也不传入视频分析内部建节点方法。
- RH 节点保存逻辑移到 useRhLibraryNodeCommands（24 行）与 rhLibraryNodeUpdates（50 行）。状态与持久化仍属于原来的应用库所有者。

## 保持的无限画布边界

运行时 ref 仍稳定，更新 current 的时点与原先相同：在 render 中让本轮失效的子节点立即读到新值。没有新增巨型 Context，也没有把领域对象加入全局 epoch。
CanvasNodeLayer / CanvasNodeSlot 的显式标量、节点级订阅和 memo 仍决定刷新范围。领域对象不是订阅源，本轮没有声称根组件不再 render。
对照修改前快照：Renderer 的渲染逻辑正文、App 的默认/下载节点 epoch、runtime 之后的 stage、选择层和 JSX 接线均未改变。

## 自审修复

旧应用保存逻辑只按 webappId 匹配，会覆盖同号 workflow。本轮将应用匹配限制为非 workflow（包括缺省 type 的历史应用），工作流继续只匹配 workflow。
更新保留条目 id、createdAt 和列表位置；同号不同类型可以共存。时间在事件回调中捕获一次，函数式 updater 重放不再重新生成时间/id。提示调用仍在 updater 之外。
既有 Comfy 参数类型转换保留，没有引入新的 any 或修改其序列化格式。

## 验证

- 定向：11 文件 / 35 用例通过；新增 10 项测试。
- 全量：340 文件 / 2,383 用例通过。
- 生产 typecheck、build:check 通过；新增测试与浏览器 fixture 的独立 TypeScript 检查 0 diagnostics。
- tests/browser/node-renderer.html：6/6。真实 React StrictMode、CanvasNodeSlot、CanvasNodeRenderer、NodeContent、NovelInputNode、useNodeCallbacks 和 RH 命令 Hook。
  - 父级 100 次无关更新，两个节点槽提交增量均为 0，ref 与库命令身份稳定。
  - epoch 失效同帧读取新服务；单节点编辑不提交兄弟节点槽。
  - 真实小说节点 textarea 输入更新 prompt/settings；真实节点删除按钮在跳过 100 次重渲染后使用最新回调并删除正确节点。
  - RH 同号不同类型保存与更新、身份保留、替换提示回调均通过。
- 关联浏览器回归：项目打开/回填 6/6、画布快捷键 8/8。
- 实际浏览器 App 启动和项目下拉入口点击通过，并关闭恢复界面。

验证范围：浏览器 fixture 使用隔离 IO/生成回调，未写用户项目或调用付费模型；没有完成 Tauri 原生桌面端到端、真实磁盘/云端保存或模型生成测试。
100 次提交指标只指隔离夹具的两个节点槽，不代表全部 App/NodeContent 子树或大型真实画布。未测 FPS。
主 bundle 约 3.658 MB，大包警告依然存在；这次架构拆分不是包体或帧率优化的证明。

## 下一步（按顺序）

点选会话已在后续一轮拆出，App 进一步降至 7,658 行；详见 ../canvasPicking/README.md。下面保留本阶段提出的顺序作为背景，当前优先项是焦点编辑异步会话。

1. **App 的参考图/分镜点选会话**：目前状态、ref、启动、取消、互斥与完成回填散落多处。按会话控制器 + 引用解析/落库命令拆出，保留普通/oref/sref、分镜首尾帧、目标删除、切项目取消等既有语义，先补回归再迁移。
2. **五组展示/选中域已抽出；核心/媒体分组文档域已改读 `contentServices.document`。** flatten 仍服务其余分组与 generation/media 接线。下一轮让 Storyboard 分组按域收 document，或开始按域缩 flatten 的 presentation；不要塞进新巨型对象。
3. **实测再改性能**：在 Tauri 固定节点规模与媒体样本，记录平移/缩放/选择的提交数、长任务和帧时间；据结果处理根级订阅或媒体解码，不能用文件变小替代性能证据。
