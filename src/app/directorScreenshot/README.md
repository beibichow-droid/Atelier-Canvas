# 3D 截图入画布边界

- `screenshotPlacement.ts`：保留现有节点尺寸、导演台右侧间距和视口中心规则。
- `createDirectorScreenshotCommand.ts`：捕获截图所属项目、导演台和相机；异步准备前后及排队写入时验证项目身份。节点仍通过现有文档 setter 插入，不维护另一份画布。
- `useDirectorScreenshotCommand.ts`：稳定 React 入口和生命周期，适配现有 OSS / 本地缓存服务。

截图 ID 在文档 updater 外生成；选择和 toast 不放进可重放的 updater。多个相机的有效截图允许分别插入，不使用“只保留最后一个”的媒体替换语义。导演台移动后的放置使用最新文档几何；删除来源或切项目后不再插入。

范围：不修改 3D 渲染循环、相机控制、截图捕获或模型执行。本地资产准备已随姿势 / Eagle 素材迁到 app/poseInput，仍复用相同接口；保存失败不会再登记不存在的资产 ID。
