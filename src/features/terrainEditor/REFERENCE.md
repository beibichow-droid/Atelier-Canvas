# 地形编辑

2026-10-21 更新：默认入口改为本地集成上游完整 Procedural Terrains 2.0.1，固定提交 `19be21b72e210851a822cd2b5725b40744206cc0`。源码与 MIT 许可在 `third_party/procedural-terrains/`；原版着色器、界面、世界模式、笔刷、节点、水、云与导出保留。内层采用独立构建的本地页面，Three.js 与主画布隔离，无远程 iframe 依赖。

Atelier 适配层仅处理本地资源路径、可移植 `.ptrterrain` 工程/成果桥接、内嵌时关闭可选账号与统计请求、隐藏时暂停渲染，以及顶部 GitHub 来源标识。普通导出仍走原版导出器，保存位置复用画布下载逻辑。成果及不可变工程进入现有历史；最新草稿进入现有本地素材缓存，切换目录前保存。完整上游静态资源 176 个、1,168,584,178 字节，逐文件 Git blob SHA-1 校验；PBR 材质的 512/1024/2048 档均保留。

重新构建：在 `third_party/procedural-terrains` 执行 `npm ci --ignore-scripts`，再从画布根目录执行 `npm run build:terrain`。主画布的常规构建使用 `public/tools/procedural-terrains/` 内已构建的本地资源。上游插件各自许可与材质 attribution 保留。

中文与界面适配：内嵌模式默认中文，沿用原版 `translateText` 词库，保留 English / Français 切换与独立语言偏好。`src/i18n/zh.json` 覆盖原版词库、控件、说明、通知与搜索关键词；工程数据、格式名和用户命名保持原文。`src/atelier/appearance.*` 仅覆盖内嵌界面，通过已有消息桥接接收画布的深色、浅色与自定义主题颜色，不修改地形、材质或光照。画布顶部保留 GitHub 来源、工程记录、发送视图 / 3D 和旧版工程入口。

交互修复：内嵌地图预览、真实高程和影像共用资源消息通道，渲染 Worker 的请求也会转回主窗口。桌面图片复用画布现有 `fetchRemoteImageAsBlob` 二进制下载，不经文本转换；仅放行原版 Esri、OpenTopoMap、Terrarium 地址，以及有限的手动地名查询。内嵌地名搜索使用 [Photon](https://github.com/komoot/photon)，保留缓存与提交后查询。断网显示底图错误与重试，坐标定位保留。

切回画布会停止地形的 `setAnimationLoop`、输入帧、缩略图刷新、延后质量预热、材质球和物件预览动画、性能诊断轮询；返回恢复已有工程，不重建地形。漫游保留进入前的相机状态，新增「返回编辑视角」，俯视、斜视和重置会先退出漫游。`SelectMenus` 只替换内嵌原生 select 的浮层展示，保留原选项值、禁用规则和 change 回调，支持长列表搜索、键盘和 Escape；鼠标操作去除焦点描边，键盘保留焦点提示。

回归入口：`tests/browser/terrain-interactions-smoke.cjs` 与 `terrain-original-smoke.cjs`。独立浏览器夹具须在 `build:terrain` 完成后启动，更新构建后重新启动夹具，避免禁用监听的 Vite 缓存静态文件列表。浏览器地图检查使用真实服务字节，并在测试路由中模拟原生下载通道的 CORS 隔离；原生二进制调用另有单元测试，不能把这些检查视作已打包 EXE 验证。

此前的有限地形实现保留在「旧版工程」，其历史、草稿、提示词与 AI 出图路径不迁移、不覆盖。以下记录描述该旧版实现。

参考上游 [ZyFou/ProceduralTerrains](https://github.com/ZyFou/ProceduralTerrains) 中的有限地形工作流。2026-10-21 核验上游 MIT 许可。现有 React、Three.js、JSZip 可直接支持本工具，无新增依赖、独立服务器或远程 iframe。

实现采用自己的 TypeScript 数据模型、CPU 噪声与笔刷、后台 Worker、Three.js 按需渲染。没有复制参考 UI、服务器、账号系统或上游源码。草稿包含 Float32 高度；历史仅保存不可变工程资源的引用，继续使用画布缓存/OSS、生成模型、渠道与历史系统。关闭工具会停止 Worker/生成等待并释放 3D 资源。

范围：有限地形、7 种噪声与 6 种混合、水力/热力侵蚀、手绘与撤销重做、PNG16 高度图导入导出、RAW、法线、材质权重、俯视图、GLB、OBJ、JSON、ZIP，以及可选 AI 概念图。PNG16 保留单通道精度；普通图片按亮度采样。129/257/513 网格均为有限采样，无无限世界、行星、流式 LOD、真实高程服务或引擎专用工程。ZIP 内提供坐标、法线和引擎导入说明；材质权重不是 Terrain3D 原生 control map。

上游署名及许可（作为来源记录保留）：

MIT License

Copyright (c) 2026 ZyFou

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
