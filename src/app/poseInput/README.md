# 姿势 / Eagle 媒体输入

- poseImagePreparation：本地 / OSS 准备策略，通过窄 IO 端口复用已有存储实现；不持有 nodes 或项目状态。
- defaultPoseImagePreparation：默认存储与 OSS 适配。供姿势单图插入、既有画布 assetDrop 的 resolvePose 和 3D 截图本地回落共同使用。
- createPoseInsertCommand：保留侧边栏避让位置、320×280 尺寸、名称和选择行为；准备前后、排队文档更新都校验项目身份。
- usePoseInsertCommand：稳定 React 回调与 StrictMode 生命周期，不把画布复制到新 store。

本地缓存保存失败时保留原来源，但不伪造可恢复的 assetId；保存成功但预览暂不可取时保留真实 assetId。OSS 上传返回 null 的本地回退、抛错的调用者错误处理及既有公开 OSS URL 路由保持。

不同姿势插入可以并存，不采用输入节点“后一次换图取代前一次”的语义。节点 ID 与选择副作用不在可重放的节点 updater 中产生。
