# Atelier 游戏 UI 分层作业

在作业目录读取 `job.json`，用 `sketch_ui <操作> --workdir <此目录>` 操作，源码运行时使用 `python sketch_ui.py`。标准输入接收 UTF-8 JSON 对象；标准输出返回 `ok`、`job`、`workdir` 和本次导出的绝对路径。错误返回非零码和 `error`。不要直接改作业 JSON。不要把策划截图、原稿样张当作最终合成图或生产素材。

外部 Agent 可从顶栏「连接 MCP」复制当前任务的提示词。每次绘图调用 `sketch_ui_draw_layer`，传入本稿的 title、layerName 和绘图 payload。使用通用 `canvas_execute` 的 `gen_image` 时在 payload 传 `sketchUi: {title, layerName}`。在工具的「生成历史」中可查看成功返回的模型原图，含重画版本。清除会从共用 SQLite 移除这些记录，保留磁盘素材和 PSD。

1. `get {}` 读取 `brief`、`sourcePath`、尺寸、风格技能、绑定画布和当前修订。用技能选择同功能、同状态的参考稿，并锁定本次色板、字体、光向、轮廓、材质。核对策划字段冲突，例如血量与百分比，记录在 `layoutNotes`。
2. `plan` 提交 `styleGuide`、`references`（画板路径或画布节点字符串数组）、`layoutNotes`、`layers`。图层数组按自底向顶顺序书写；用 / 书写父组/子组路径。相邻图层共享相同父组，离开后再出现的同名组独立创建，以保留原叠放顺序。每层有 `id/name/kind/group/x/y/width/height`，坐标是画板左上往右下的像素。绘画层 `kind=image` 附 `prompt`，独立透明件用 `requireAlpha=true`。每个可替换对象单独一层；整屏参考只用于审图。矩形平色控件可用 `kind=shape,color=#RRGGBB`；单行文字用 `kind=text,text,size,color`，字号为像素，默认微软雅黑粗体。当前版本只支持单行；较长文案需拆行，或在 PSD 模板中编辑。
3. 对每个绘画层按目标画布和会话操作。核对模型及渠道，关联原稿局部和已通过样张，生成后检查 `completed=true`、读取实际画面，再保存独立 PNG。断线先查原任务。通过 `submit {"layerId":"boss","sourcePath":"本机PNG绝对路径","nodeId":"…","taskId":"…","requestId":"唯一ID"}` 接收新版。画框中部等比完整放入，必要时改画或在规划时调整画框。
4. `preview {}` 生成整屏对照 PNG，未提交层留空，待审和已退回层展示最新候选。将它与母版并排检查信息层级、光向、描边、色阶、字位留白及透明边缘。通过 `review {"layerId":"boss","version":1,"decision":"approve","reason":"轮廓与样张一致","requestId":"唯一ID"}` 记录审核。退回用 `reject`，写具体原因，仅重画相应图层及被影响的依赖项，重新 `submit` 和审核。每个逻辑写入重试沿用原请求和 ID。更改绘画要求或风格会使对应旧稿失效。
5. `export {}` 仅在所有素材已通过时输出 `psdPath`、`previewPath`。重开 PSD 验证图层数、名称、原生文字值。使用已有「PSD 转 Unity UI」继续切片与导出清单，数字、时间、按钮文字、血条填充、排名分别映射。

`submit`、`review` 必须有独立 requestId；`plan` 也支持 requestId。并发规划可指定 `expectedRevision`。新候选返回的版本号从 1 开始。已通过的其他层不会因某一层重画而被重置。调整整体风格参考会使绘画层重新待制。
作业可指定 model、channel 两个字段，按实际画布模型 ID 与渠道匹配。人工可以写明理由退回已经通过的最新候选。历史版本供查阅，不能覆盖最新审核。
