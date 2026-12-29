# 项目生命周期装配边界

本目录接入现有无限画布，不新建文档状态副本。画布节点/连接/视口仍由既有 refs、React 发布与画布交互系统管理，项目文件 I/O 仍由 `useProjectManager` / `useProjectIO` 执行。

## 项目打开 Illegal invocation 修复（2026-09-05，后续轮次）

`useProjectOpenActions` 的裸 `requestAnimationFrame` / `cancelAnimationFrame` 注入会让 `r.frame()` 使用错误的浏览器接收者，项目读取完成后仍弹 Illegal invocation。已改为闭包调用 `window` 方法；使用真实 Hook 的浏览器隔离页先复现“加载完成 + 错误”，再确认项目面板、切换器、云端入口的名称同步、关闭逻辑和两帧 clean 标记均恢复。新增 5 个接收者/取消帧测试，以及 App 调度装配的 AST 防回退检查。测试中的磁盘读取与下载为替身，不是原生桌面文件打开验收。

同轮分组拖拽已拆入 `../groupDrag/`，App 10,728 → 10,372 行；全量 289 文件 / 1,777 用例、类型和生产构建通过。具体边界与后续计划见 `../groupDrag/README.md`。

## 本阶段职责

- `useCommittedProjectSession`：在同一个 layout effect 中先更新共享项目 ID ref，再通知现有会话；Agent、Recipe、生产输出读取的项目 ID 与生成会话保持一致。复用 `generationDocumentSession`，没有引入第二种文档身份。
- `projectRecoveryController`：从当前项目检查点恢复生产元数据，沿用已有 reconciliation 和保存规则。普通渲染不重复恢复；同项目经过 loading 重开后允许恢复。暂时空画布不消耗恢复机会，等待后续节点到达。
- `projectEmergencySave`：保留 `__qdmEmergencySave`、`__qdmFlushProjectAutosave` 外部接口；先冲刷已绑定项目的自动保存，失败再按原名/紧急命名保存 workflow+assets。加载态拒绝保存，项目切换后不继续旧 fallback，也不把新项目标成 clean。旧注册清理不能删除新注册。
- 对应两个 React hook 只连接已提交依赖和生命周期，业务规则在可独立测试的控制器中。恢复控制器不创建节点、不调用生成 API，也不自动执行 pending tool calls；实际发布恢复状态仍沿用现有生产中心行为。

## 恢复与保存阶段验收（2026-09-05，上一阶段）

- 与 `../history/` 的保存拆分一起：`App.tsx` 从 11,712 行 / 552,869 字节降至 11,519 行 / 543,391 字节，净减 193 行。本轮 8 个实现模块各 12–84 行；App 仍然很大，项目打开/导入/清空并未整体拆完。
- 新增 46 个用例，覆盖同提交多终态保存、进度不落盘、交互期延迟、写入顺序、配额重试、项目加载/恢复/重开、空画布延后恢复、跨项目紧急保存和注册所有权。
- 生产恢复测试使用真实检查点存取及 reconciliation；历史 I/O、计时器和项目保存使用替身，不代表真实 SQLite 耐久性或桌面端到端验收。
- 自审对照本轮开始时 App 完整快照：仅替换三个目标编排区块、项目会话提交及对应导入/旧 ref。没有改动拖拽、缩放、连线、分组、模型载荷或撤销算法。
- 全量 273 文件 / 1,601 用例通过，类型检查和生产构建通过；149 个构建 JS chunk 的静态 import 图无环。仍有约 3.62MB 主入口、混合动态/静态导入和 Browserslist 陈旧提示。
- 未重启用户 Tauri 窗口，未执行付费生成、桌面 UI 或大画布帧率测量。本轮减少根组件职责，不宣称全树渲染或掉帧已经解决。

## 打开与清空阶段（2026-09-05，本阶段）

- `clearCanvasDocument` 负责清空事务顺序，`canvasInteractionReset` 只复位选择/连线/编辑通道，`useClearCanvasDocument` 连接现有缓存、历史和 React setter。先将会话置为不可写，再同步清空五类文档 refs、发布 React、提交视口与 clean 基线，最后恢复就绪。清空保留全局历史，仅按既有规则脱离旧节点的生成态。
- 新增显式 `generationDocumentSession.replace`：连续两个未保存画布的项目 ID 即使同为 null，旧生成租约也会失效。这里只接入清空/新建路径；文件导入的同 ID 替换尚未统一接入。
- `projectOpenActions` 统一顶栏、空画布、项目面板和 OSS 打开后的交互复位、名称同步、面板行为与提示；保留云端下载 → 刷新本地列表 → 按需刷新云列表 → 打开的顺序。清空/新请求/卸载取消旧操作的完成提示和双帧 clean 回调。
- `useProjectManager.openProject` 沿用已有请求编号，返回 true 表示完成、false 表示已失效；清空和卸载使编号失效。`projectOpenWriteGuard` 同时在入队前和 React 求值时校验，覆盖项目集合、身份和经传入 setter 的后台媒体回填。旧请求的进度和 finally 不再关闭新请求的加载态。
- 新建入口统一走清空流程，消除空画布入口只改项目 ID 而遗留批注/涂鸦等状态的差异。空画布仍在最新内部视口中以 zoom=1 将世界原点居中；立即提交 viewRef、视口发布与 DOM，避免小地图和主视口不同步。

### 验收

- App：11,519 → 11,373 行；543,391 → 537,491 字节，净减 146 行。新增 6 个实现模块各 9–64 行，未建立影子文档或新的大组件。
- 新增 18 个回归用例；全量 275 文件 / 1,619 用例、类型检查、生产构建通过，149 个 JS chunk 静态依赖无环。覆盖未保存文档替换、refs 同步清空、全通道复位、视口居中、命名延迟、过期 React 求值、重复打开和云端下载竞态。
- 对照本轮 App 完整快照，所有非空业务行的变化均属于目标区块提取、入口去重和相关导入。未改模型请求载荷、工作流追加、历史墓碑或撤销算法。打开文件的底层解析/资源读取未搬入这些控制器。
- 开发服务 `localhost:5173` 对新 `useClearCanvasDocument` 模块返回 200。按 computer-use 技能初始化后，枚举桌面窗口报 `failed to launch codex app-server: program not found`；未操作或重启用户 Tauri 窗口，未执行 Nano Banana 2 / 4K、视频或对话真实请求，也未测大画布 FPS。
- 自动测试中的调度、窗口动作和存储 I/O 使用替身，不等同于桌面打开文件的端到端验证。主入口仍约 3.62MB，构建的大包/混合导入/Browserslist 提示仍在，未将架构瘦身写成帧率收益。

## 文件导入与可见回传阶段（2026-09-05）

- 实际点击核对后确认：当前窗口展示文件夹导入；旧工具栏项目加载入口和 JSON 模式不是当前可见主入口。因此本阶段同时接入 `useTauriCategorizedImport` 的最终提交、保留的 JSON 适配器和旧 `useProjectIO` 加载路径，没有把文件夹直拷改成 Base64 导入。
- `projectImportPreparation` / `prepareFolderImport` 在无文档 setter 的阶段完成检查、节点/历史准备和媒体预览回填。`commitProjectImport` 统一同步 refs、React 发布、交互复位、未保存项目身份与生成会话替换。准备失败不提前清空旧画布；缺失分组、连线、批注、涂鸦不再沿用旧项目集合。
- 保留各入口差异：文件夹导入保留非空历史替换和聊天合并；JSON 保留完整历史和聊天合并；旧加载路径保留平台历史上限及 keepAllHistory、URL 转换和大数据 hydration 策略。工作流追加代码逐字核对未改。历史提交使用 storage-origin setter，不将导入窗口差异解释为用户删除。
- `projectImportRequest` 区分请求序号与文档 token，防止取消、重入、卸载和项目切换后的迟到提交。文件夹 picker 也持有请求身份，旧 finally 不再清除新取消令牌。已经开始的磁盘直拷/素材库写入不回滚；细粒度资源任务中断仍需后续治理。
- 预览资源在准备时已登记，因此导入提交复用清空事务时保留显示 URL 映射，避免撤销新文档的 Blob 地址；普通清空仍释放映射。此阶段没有实现按文档精确回收所有暂存资源，不能宣称资源生命周期治理已经完成。
- `projectImportFeedback` 只对 `success: true` 显示完成和延迟关闭；取消、null 和失败结果保留窗口，旧进度/finally/关闭定时器不影响新任务。窗口现在显示结束后的错误/取消信息。App 的公共 I/O 进度也抽成独立控制器，旧隐藏定时器不能关闭新进度。

### 验收与边界

- App 11,373 → 11,358 行（仅净减 15 行，仍是巨大根组件）；`useProjectIO` 2,339 → 2,066 行；JSON 导入 230 → 53 行；文件夹导入 703 → 569 行；导入导出窗口 577 → 542 行。字节变化含换行符归一化，不以字节减少冒充架构收益。新职责模块各 10–133 行。
- 新增 42 个用例；全量 277 文件 / 1,661 用例通过，类型检查和生产构建通过；149 个构建 JS chunk 静态依赖无环。仍有约 3.62MB 主入口、混合导入和 Browserslist 提示。没有实测大画布 FPS，不将重复提交减少写成帧率保证。
- 通过 computer-use 技能尝试桌面枚举，接口仍报 `failed to launch codex app-server: program not found`。未重启或直接操作用户 Tauri 窗口，未执行付费图片/视频/对话生成。
- 在实际浏览器应用点击“更多工具 → 保存项目 → 导入 → 导入项目”，确认实际入口；浏览器不具备 Tauri invoke，实际错误现在可见，窗口没有假报成功或自动关闭。这不是桌面文件导入成功验收。
- 在 `tests/browser/project-import.html` 真实点击：成功后 2 节点/1 连线/1 批注/1 涂鸦、refs=2、提交=1；损坏输入保留数据；取消再释放迟到结果、切换文档再释放结果均不增加提交数。该页使用真实准备/提交/React 回传控制器，但文件读取和清空适配器是模拟的，不等同实际素材/SQLite/Tauri 端到端测试。
- 点击测试发现浏览器原生定时器被作为对象方法调用时的 Illegal invocation，已改成显式包装并重新点击验证成功。仅自动测试无法覆盖该环境差异。
- App 当前文本与本轮计划变更快照一致，仅额外接入模态框的 importDocument；旧工作流追加及其后续导出逻辑与本轮起始快照一致。没有改模型请求载荷、拖拽、缩放、连线手势或撤销算法。

## 边界与下一步

1. 历史冷启动、模式切换、分页与补载已在后续阶段拆入 `../history/`；App 净减 392 行至 10,966 行，验收见 `../history/README.md`。历史写入归一化、运行态同步与删除保存调度已在 `../history/`。导入提交边界已接入三个入口。工作流追加走 `prepareWorkflowAppend` / `commitWorkflowAppend`，只追加当前文档，不经过 replace/clear。文件夹导入回退路径的暂存 object URL 走 `importObjectUrlSession`：提交 `adopt` 后交给文档，取消/卸载才 revoke；不回收 assetStore / convertFileSrc。导入后的 clean 基线保持“未保存脏”——不要在 `commitProjectImport` 里 markClean，打开已绑定项目仍走两帧 clean。`hydrateProjectData` / 流式水合在导入时接受会话工厂，不写全局 Base64 缓存。JSON、旧加载与文件夹回退三条替换入口提交后 adopt，取消才 revoke。项目打开仍走无会话水合。直拷/ZIP 取消走 `isProjectImportAborted`：取消不再回退 Blob，也不再读下一条 ZIP；已开始的单条写盘不回滚。ZIP 历史空 URL 回填走 `restoreZipHistoryMediaUrls`，await 后再闸。直拷批次 `copy_local_files_batch` 返回后先 throwIfCancelled，取消不再登记本批。后台媒体补全已按字段合并：换素材仍整节点跳过，prompt 等非身份设置不再否决预览。历史拖入取消回填 URL 已复用本目录 `importObjectUrlSession`（仅会话新建地址可回收，合并器不 revoke）。插入项目已拆成当前文档追加：打开/清空 `saveSession.replace` 会使插入 capture 失效；不要复用打开替换事务，也不要 markClean。五组展示/选中域已抽出；核心/媒体分组文档域已按域读取。下一轮：让 Storyboard 分组按域收 document。
2. 提取历史冷启动、分页重载、模式切换与删除调度，区分“存储窗口变化”和“用户删除”；不要把冷索引压缩当成删除墓碑，也不要把全局历史错误地按项目清空。
3. 继续审核生成的直接 DOM/事件旁路、后台媒体整数组替换与用户修改的冲突、导入期间的 clean 基线，以及保存完成回调的归属。打开通道已增加请求守卫，不代表所有素材辅助函数都有持久化节点 incarnation。已经进入项目底层保存器的操作仍由其自身生命周期控制，本目录不会撤销已开始的文件写入。
4. 上述写入边界稳定后再推进节点按 ID 订阅；用真实画布的 React 提交数、可见节点量和帧时间定位热点，不以 App 行数替代性能数据。
