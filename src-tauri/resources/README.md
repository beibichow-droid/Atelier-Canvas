# QiaoDoumayi 本地接收器

## 文件说明

- `QiaoDoumayi-local-server.py` - Python源代码
- `QiaoDoumayi-Server.exe` - 打包后的可执行文件（需要打包生成）
- `build_exe.py` - 打包脚本
- `QiaoDoumayi-Server.spec` - PyInstaller配置文件

## 开发模式 vs 生产模式

### 开发模式（npm run tauri dev）
- 使用Python脚本运行
- 需要安装Python和依赖
- 方便调试和修改

### 生产模式（打包后的应用）
- 优先使用打包的exe文件
- 如果exe不存在，回退到Python脚本
- 用户无需安装Python

## 打包步骤

### 方法1：使用批处理文件（推荐）

在项目根目录运行：
```bash
打包本地接收器为EXE.bat
```

### 方法2：手动打包

1. 安装依赖：
```bash
pip install pyinstaller pillow
```

2. 进入资源目录：
```bash
cd src-tauri/resources
```

3. 运行打包：
```bash
python build_exe.py
```

或直接使用PyInstaller：
```bash
pyinstaller --onefile --name=QiaoDoumayi-Server QiaoDoumayi-local-server.py
```

4. 复制生成的exe：
```bash
copy dist\QiaoDoumayi-Server.exe .
```

## 测试

### 测试exe文件

在项目根目录运行：
```bash
测试打包的EXE.bat
```

或手动运行：
```bash
cd src-tauri\resources
QiaoDoumayi-Server.exe --port 9528
```

访问 http://127.0.0.1:9528/ping 测试是否正常。（端口 9528 与阿里云代理 9527 错开）

### 测试Tauri集成

```bash
npm run tauri dev
```

在应用中创建"本地保存"节点，点击"启动"按钮测试。

## API接口

- `GET /ping` - 健康检查
- `GET /status` - 服务状态
- `GET /config` - 获取配置
- `POST /save` - 保存单个文件
- `POST /save-batch` - 批量保存文件
- `POST /config` - 更新配置

详细API文档请参考Python脚本中的注释。

## 配置

默认配置：
- 端口：9528（与阿里云代理 9527 错开）
- 保存路径：`~/Downloads/QiaoDoumayi`
- PNG转JPG：开启
- JPG质量：95

可通过命令行参数修改：
```bash
QiaoDoumayi-Server.exe --port 8080 --dir "D:\MyFiles"
```

## 文件大小

- Python脚本：约 30 KB
- 打包后exe：约 15-20 MB（包含Python解释器和所有依赖）
- 使用UPX压缩后：约 8-12 MB

## 依赖

- Python 3.6+
- Pillow（用于图片格式转换）

打包后的exe文件已包含所有依赖，无需额外安装。

## 故障排查

### 问题1：打包失败

检查是否安装了PyInstaller和Pillow：
```bash
pip install pyinstaller pillow
```

### 问题2：exe运行报错

尝试在控制台模式下运行，查看错误信息：
```bash
pyinstaller --onefile --console QiaoDoumayi-local-server.py
```

### 问题3：杀毒软件报毒

这是PyInstaller打包的常见问题，可以：
1. 添加到杀毒软件白名单
2. 使用代码签名证书签名
3. 提交到杀毒软件厂商进行白名单申请

### 问题4：Tauri无法启动服务器

检查Rust日志，确认：
1. exe文件路径是否正确
2. 是否有执行权限
3. 端口是否被占用

## 更新日志

### v1.0.0
- 初始版本
- 支持文件保存、批量保存
- 支持PNG转JPG
- 支持缩略图缓存

## 许可证

MIT License
