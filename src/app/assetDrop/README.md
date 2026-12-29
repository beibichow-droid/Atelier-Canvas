# 画布素材拖放边界（2026-09-05）

本阶段从 App.tsx 拆出历史、素材库、姿势和本地 Skill 图片的拖入逻辑，并接管本地 Skill「发送到画布」入口。App 从 10,239 行降至 9,853 行，净减少 386 行；没有改动画布视觉、生成配置、连线或项目持久化格式。

## 职责与数据流

`useCanvasAssetDrop` 只组合现有文档、视口与选择状态端口，不建立第二份画布数据仓库。

- `assetDropPayload` 校验拖放协议；`assetDropEvents` / `assetDropRouting` 决定事件归属并冻结世界坐标。
- `prepareAssetDrop` 编排异步读取；`assetDropServices` 延迟加载已有媒体、OSS 和本地读取实现。
- `assetDropNodes` 构建节点，沿用既有尺寸、恢复字段、命名及各入口选择规则。
- `assetDropRuntime` 管理并发任务、项目 lease、暂停/卸载失效和 loading 清理，在函数式更新中对最新文档追加节点。
- `probeDropImage` 管理私有图片探测的超时、取消与处理器清理；不会撤销共享缓存 URL。

监听器不再依赖 nodes 或素材目录数组，节点进度/目录变化只更新最新绑定，不反复解绑重绑。ID 在 React updater 外产生，updater 重放保持同一 ID；命名以提交时的最新节点为准。App 中的 hook 依赖 CanvasStage 在父组件 layout effect 前提交 canvasRef；当前画布只在 suspended 时移除，不存在额外 key 替换。

## 修复的边界

1. 历史素材进入分镜上传区时，在捕获阶段先路由，再决定是否阻止传播；RH 上传区同样交还节点自身处理，避免吞事件和重复新增。
2. 读取途中切换项目、暂停画布或卸载后，旧任务不能向新文档写节点或选择状态，旧 loading 会清理。
3. 本地 Skill 按钮在读取前冻结落点，读取中平移缩放不会把图片投放到另一个位置。
4. 并发完成使用函数式追加，保留当前节点上的新回传字段；React 延迟执行 updater 时再次检查项目归属。

已有素材解析器中部分原生/网络 IO 不支持 AbortSignal：本阶段隔离其文档提交并停止后续准备阶段，不声称强制中止所有底层 IO，也不删除它们写入的共享缓存。

## 验证与自审

- 全量 Vitest：303 个文件、1,872 项通过，其中本阶段新增 43 项。
- `npm run typecheck`、`npm run build:check` 通过；149 个产物 JS chunk 的静态依赖无环。
- 浏览器手动点击 `tests/browser/asset-drop.html` 的运行按钮：真实 React StrictMode + DataTransfer + 捕获/冒泡事件六组通过，无未捕获窗口错误。
- 六组覆盖冻结落点/异步回传字段、视频音频元数据、分镜/RH 事件传播、素材库/姿势/本地图片、项目替换、暂停恢复卸载。
- 浏览器测试使用模拟素材 IO、生成回传与节点上传子处理器，不等于真实分镜上传、Tauri 文件读取、OSS 上传或付费生成端到端验收。本轮没有操作桌面 exe，没有进行 FPS 测量。
- 应用浏览器主界面加载检查通过；这不等于打开用户磁盘项目的验收。
- 审阅了原入口的尺寸、poster/thumbnail、OSS-only、本地 asset ID、选择规则和最新节点命名；App 与本轮预期修改快照完全一致，保留既有未提交改动。
- 构建仍有原有的大 chunk、混合静态/动态 import 与旧 Browserslist 数据提示；此阶段是状态边界与架构治理，不声称包体或帧率显著下降。

浏览器夹具调试时修正了两处测试自身问题：合成 DragEvent 的小数坐标取整，以及夹具 canvas ref 与绑定组件的提交顺序。最终断言使用实际事件坐标，生命周期顺序与 App 保持一致。

历史拖入的异步回填已改成文档字段级合并：乐观节点上的位移/已提交缩放、prompt、换素材不再被整节点替换盖掉；未改过的字段和未缩放时的回填尺寸仍可落地。灯箱/对话发送已在 `../mediaSend/`。

取消回填 URL 复用 `createImportObjectUrlSession`：只有本 drop 工厂新建的 Blob 才登记；提交成功 `adopt`，切项目/卸载/取消 `dispose`。乐观预览仍用历史项原地址，合并器与后台媒体补全都不 `revokeObjectURL`。显示缓存 / assetStore / convertFileSrc 借来的地址不进会话。本地图片缓存路径若已 `registerDisplayUrlAssetId`，也不走该工厂，避免回收共享映射。

## 下一步

插入项目已拆为独立追加服务（现场右侧落点 + 保存会话 epoch）。五组展示/选中域已抽出；核心/媒体分组文档域已按域读取。不要复用打开替换事务，也不要把工作流追加改成 replace。下一轮：让 Storyboard 分组按域收 document，或灯箱发送若自建 Blob 再复用同一 URL 会话。节点按 ID 订阅要等真实桌面 commit/帧耗时采样后再决定。
