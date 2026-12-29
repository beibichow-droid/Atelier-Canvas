#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
使用PyInstaller将本地接收器打包成独立的exe文件

使用方法：
1. 安装依赖：pip install pyinstaller pillow
2. 运行此脚本：python build_exe.py
3. 生成的exe文件在 dist 目录中
"""

import os
import sys
import subprocess

def main():
    print("=" * 60)
    print("  QiaoDoumayi 本地接收器 - 打包工具")
    print("=" * 60)
    
    # 检查PyInstaller是否安装
    try:
        import PyInstaller
        print("✓ PyInstaller 已安装")
    except ImportError:
        print("✗ PyInstaller 未安装")
        print("\n请先安装 PyInstaller:")
        print("  pip install pyinstaller")
        return 1
    
    # 检查Pillow是否安装
    try:
        import PIL
        print("✓ Pillow 已安装")
    except ImportError:
        print("✗ Pillow 未安装")
        print("\n请先安装 Pillow:")
        print("  pip install pillow")
        return 1
    
    print("\n开始打包...")
    print("-" * 60)
    
    # PyInstaller命令
    # --onefile: 打包成单个exe文件
    # --noconsole: 不显示控制台窗口（后台运行）
    # --name: 指定输出文件名
    # --icon: 指定图标（可选）
    # --add-data: 添加额外的数据文件（如果需要）
    
    script_path = "QiaoDoumayi-local-server.py"
    
    if not os.path.exists(script_path):
        print(f"✗ 找不到脚本文件: {script_path}")
        return 1
    
    # 基础命令
    cmd = [
        "pyinstaller",
        "--onefile",                    # 单文件模式
        "--name=QiaoDoumayi-Server",    # 输出文件名
        "--clean",                       # 清理临时文件
        script_path
    ]
    
    # 如果需要隐藏控制台窗口（生产环境推荐）
    # 注意：使用 --noconsole 后将看不到任何输出，调试时建议去掉
    # cmd.insert(2, "--noconsole")
    
    print(f"执行命令: {' '.join(cmd)}")
    print("-" * 60)
    
    try:
        result = subprocess.run(cmd, check=True)
        print("-" * 60)
        print("✓ 打包成功！")
        print(f"\n生成的文件:")
        print(f"  dist/QiaoDoumayi-Server.exe")
        print(f"\n使用方法:")
        print(f"  1. 将 dist/QiaoDoumayi-Server.exe 复制到 Tauri 的 resources 目录")
        print(f"  2. 修改 Rust 代码，将 'python' 命令改为 'QiaoDoumayi-Server.exe'")
        print(f"  3. 用户无需安装 Python 即可使用")
        return 0
    except subprocess.CalledProcessError as e:
        print(f"✗ 打包失败: {e}")
        return 1

if __name__ == '__main__':
    sys.exit(main())
