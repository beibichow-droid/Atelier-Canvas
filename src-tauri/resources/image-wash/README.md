# 图片增强组件发行

工具使用 `manifest.json` 校验、安装组件；安装与生成均在本机执行。

用户可在质感增强中点击「下载组件」，也可在首次处理时自动下载、安装并继续处理图片。
下载界面复用图像放大组件，显示进度、缓存位置，支持停止、断点续传、自动重试及 SHA-256 校验。
安装清单内置到 EXE，全新电脑不需要附带清单或预装 Python / ComfyUI。
已有完整运行环境直接复用；程序旁的 `image-wash/atelier-image-wash-v1.zip` 仍可用于离线安装。

当前离线包已生成，清单中的 `url` 为 null：参考部署指南没有给出可直接使用的下载地址。
在线发行前必须将现有 ZIP 上传到下载服务器，并配置用户可访问的 HTTPS 直链。
不会连接其他客户端的账号、额度或下载接口。

在线发行：把 ZIP 上传到自己的下载服务器，运行以下命令配置直链，再重新构建桌面程序：

```powershell
npm run image-wash:source -- "https://你的下载域名/atelier-image-wash-v1.zip"
npm run tauri:build:prod
```

配置命令保留生成的 `archive`、`sizeBytes`、`unpackedBytes` 和 `sha256`。
Windows 生产打包前会校验已配置的下载地址；未配置地址时仍支持本地模型目录模式。
用户从云盘下载 ZIP 并解压后，在质感增强底部的「本地模型路径」选择包含
`ComfyUI`、`python_embeded` 和 `canvas-local-package.json` 的根目录即可。
目录通过完整性与 GPU 环境检查后保存到当前设备；选择失败或取消不替换已有目录。
ZIP 不内嵌进 NSIS 安装器；可按需下载，也可与程序一同离线分发。

重新制作：

```powershell
python scripts/package-image-wash.py <已验证的模型包目录> src-tauri/resources/image-wash --url <HTTPS直链>
```

包中包含 Python、ComfyUI 本体、TE-ComfyUI-DLSS5 及其原有声明文件；
不包含 Flux/H3 等生成权重、其他节点、输入输出图片及用户设置。
仅缺少 Depth Anything V2 Small 权重的已有环境，会从作者的 Hugging Face 仓库自动补齐，
下载后核对固定 SHA-256。

下载目录为用户选择的画布缓存目录下 `local-models/image-wash/downloads`，
安装目录为 `local-models/image-wash/runtime`。新缓存保存 `runtime.json`，缓存迁移后重建当前设备路径。
已有模型包直接复用；保留旧版 `image-wash-package.json` 兼容，不加入 API 备份。
解压前检查磁盘空间和路径，失败或中止不会标记为安装成功；再次处理可重试。
