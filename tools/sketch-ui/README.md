# 草图精绘后端

作业协议见 [CLI_GUIDE.md](CLI_GUIDE.md)。双击 Atelier 中的工具卡可使用本后端；开发时通过标准输入传入 UTF-8 JSON。

```powershell
python -m pip install -r requirements.txt
python -m unittest -v test_sketch_ui
python -m PyInstaller --noconfirm sketch_ui.spec
```

Windows 独立程序位于 `dist/sketch_ui.exe`，包含解析/写入 PSD 所需的运行时，调用正式程序无需预装 Python、Node 或 Photoshop。中文文字预览和原生文字均使用 Windows 的 Microsoft YaHei Bold。接到既有「PSD 转 Unity UI」导出切片时，该工具另有其 Photoshop 依赖。

`point-type.zlib` 是由本机技能的 `assemble-psd.cjs` 生成一个自有的单字符 “T” 样例后，抽出的 Photoshop TySh 点文字描述块；无美术素材或字体文件。生成时使用 MicrosoftYaHei-Bold、20 px、#123456。导出代码重设正文、UTF-16 样式区间、字号、颜色、矩阵和索引，同时用同一字体绘制文字缓存。它支持单行点文字和常规嵌套在组件组下的独立图层；多段混排与复杂智能对象请使用原模板继续编辑。

`test_sketch_ui.py` 用独立像素图构造输入，检查透明度、坐标、组、单独开关、中文文字内容、重开合成与预览的像素误差、风格改变后的失效、审核意见和请求重试。成品保存在作业目录的 `exports/r<修订>/`，旧版文件不被覆盖。

独立程序也内置 Agent 启动入口 `sketch_ui.exe agent plan|paint --workdir DIR --server SERVER [--layer-id ID]`。绘画和规划需要已配置的 Codex CLI 与本机 Atelier 画布；生成图像会使用所选渠道。启动器在当前进程内调用 worker，作业读写直接调用本机模块，无需起第二个 EXE。
