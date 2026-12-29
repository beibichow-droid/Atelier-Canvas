# 图片图层面板边界

- EditImageLayersPanel 只组装标题、历史按钮、上传入口和图层列表；EditImageLayerRow 与 BaseImageLayerRow 分别展示叠加层与底图。保留原明暗主题、工作区/非工作区尺寸和面板收起方式。
- 面板仅接收图层视图数据与操作回调，不接收 CanvasNode、整份画布节点数组、模型配置、历史数组或节点 setter。
- useLayerPanelDrag 拥有拖拽 ID、目标高亮、420ms 长按计时；这些临时 UI 状态不再放在 InputImageNode。关闭、卸载及 pointercancel 清理计时/拖动状态，普通 hover 不发布文档命令。
- layerPanelCommands 提供纯函数：面板逆序与文档存储顺序转换、透明度更新。InputImageNode 使用最新 settings ref 接线到现有图层历史命令，不复制上传、合并、模型生成或回传业务。
- Portal 锚点、面板开关、活动图层选择和底图透明度仍由图片编辑宿主持有，因为覆盖层和工具栏也使用它们；没有为了拆文件再造一份状态。
- useOpacityGesture 仅拥有指针/键盘手势的临时结束监听，不保存透明度；通过命令端口开始/结束历史分组。pointerup、pointercancel、窗口失焦、抬键、控件失焦、收起和卸载都结束分组，不回滚已应用数值。
- 同帧冲突由文档提交回执返回，面板只展示 historyError，不自行移动撤销游标或重试写入。具体语义及独立组件兼容限制见 layerHistory/README.md。

验证：9 项纯命令单测；tests/browser/edit-layer-panel.html 使用真实面板和文档图层命令测试滑杆、撤销/重做、拖放、主题、收起、长按、卸载、禁用按钮，以及 100 次拖拽高亮不渲染父节点。上传和合并只验证回调路由与按钮保护，不发起资源 IO 或付费生成。
