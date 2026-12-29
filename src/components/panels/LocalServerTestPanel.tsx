import React, { useState, useEffect } from 'react';
import { X, Play, Square, RefreshCw, CheckCircle, XCircle } from 'lucide-react';
import { invoke } from '@tauri-apps/api/core';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface LocalServerTestPanelProps {
    isOpen: boolean;
    onClose: () => void;
    isDark: boolean;
}

export const LocalServerTestPanel: React.FC<LocalServerTestPanelProps> = ({
    isOpen,
    onClose,
    isDark
}) => {
    useUiLanguage();
    const [isRunning, setIsRunning] = useState(false);
    const [port, setPort] = useState(9528);
    const [status, setStatus] = useState<any>(null);
    const [loading, setLoading] = useState(false);
    const [message, setMessage] = useState('');

    // 检查服务器状态
    const checkStatus = async () => {
        try {
            const running = await invoke<boolean>('check_local_server_status');
            setIsRunning(running);
            
            if (running) {
                const statusData = await invoke<any>('ping_local_server', { port });
                setStatus(statusData);
                setMessage('服务器运行正常');
            } else {
                setStatus(null);
                setMessage('服务器未运行');
            }
        } catch (error) {
            console.error('检查状态失败:', error);
            setIsRunning(false);
            setStatus(null);
            setMessage(`错误: ${error}`);
        }
    };

    // 启动服务器
    const startServer = async () => {
        setLoading(true);
        setMessage('正在启动服务器...');
        try {
            const result = await invoke<string>('start_local_server', { port });
            setMessage(result);
            setTimeout(checkStatus, 1000); // 1秒后检查状态
        } catch (error) {
            setMessage(`启动失败: ${error}`);
        } finally {
            setLoading(false);
        }
    };

    // 停止服务器
    const stopServer = async () => {
        setLoading(true);
        setMessage('正在停止服务器...');
        try {
            const result = await invoke<string>('stop_local_server');
            setMessage(result);
            setIsRunning(false);
            setStatus(null);
        } catch (error) {
            setMessage(`停止失败: ${error}`);
        } finally {
            setLoading(false);
        }
    };

    // 测试保存文件
    const testSaveFile = async () => {
        if (!isRunning) {
            setMessage('请先启动服务器');
            return;
        }

        setLoading(true);
        setMessage('正在测试保存文件...');
        
        try {
            // 创建一个测试图片（1x1像素的红色PNG）
            const testImageBase64 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';
            
            const response = await fetch(`http://127.0.0.1:${port}/save`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    filename: `test_${Date.now()}.png`,
                    content: testImageBase64,
                    subfolder: 'tauri_test'
                })
            });

            const result = await response.json();
            
            if (result.success) {
                setMessage(`测试成功！文件已保存到: ${result.path}`);
            } else {
                setMessage(`测试失败: ${result.error}`);
            }
        } catch (error) {
            setMessage(`测试失败: ${error}`);
        } finally {
            setLoading(false);
        }
    };

    // 组件挂载时检查状态
    useEffect(() => {
        if (isOpen) {
            checkStatus();
        }
    }, [isOpen]);

    if (!isOpen) return null;

    return (
        <div className={`fixed inset-0 z-50 flex items-center justify-center ${
            isDark ? 'bg-black/50' : 'bg-black/30'
        }`} onClick={onClose}>
            <div 
                className={`w-[600px] max-h-[80vh] rounded-lg shadow-2xl overflow-hidden ${
                    isDark ? 'bg-zinc-900 border border-zinc-700' : 'bg-white border border-zinc-300'
                }`}
                onClick={(e) => e.stopPropagation()}
            >
                {/* 头部 */}
                <div className={`flex items-center justify-between p-4 border-b ${
                    isDark ? 'border-zinc-700' : 'border-zinc-200'
                }`}>
                    <h2 className={`text-lg font-semibold ${
                        isDark ? 'text-white' : 'text-zinc-900'
                    }`}>
                        {tUi("本地接收器测试")}</h2>
                    <button
                        onClick={onClose}
                        className={`p-1 rounded hover:bg-zinc-700/50 transition-colors ${
                            isDark ? 'text-zinc-400' : 'text-zinc-600'
                        }`}
                    >
                        <X size={20} />
                    </button>
                </div>

                {/* 内容 */}
                <div className="p-6 space-y-6">
                    {/* 状态显示 */}
                    <div className={`p-4 rounded-lg ${
                        isDark ? 'bg-zinc-800' : 'bg-zinc-100'
                    }`}>
                        <div className="flex items-center gap-2 mb-2">
                            {isRunning ? (
                                <CheckCircle className="text-green-500" size={20} />
                            ) : (
                                <XCircle className="text-red-500" size={20} />
                            )}
                            <span className={`font-medium ${
                                isDark ? 'text-white' : 'text-zinc-900'
                            }`}>
                                {tUi("状态: ")}{isRunning ? tUi("运行中") : tUi("未运行")}
                            </span>
                        </div>
                        
                        {status && (
                            <div className={`text-sm space-y-1 ${
                                isDark ? 'text-zinc-400' : 'text-zinc-600'
                            }`}>
                                <div>{tUi("版本: ")}{status.version}</div>
                                <div>{tUi("端口: ")}{status.port}</div>
                                <div>{tUi("保存路径: ")}{status.save_path}</div>
                                <div>{tUi("PIL可用: ")}{status.pil_available ? tUi("是") : tUi("否")}</div>
                            </div>
                        )}
                    </div>

                    {/* 端口设置 */}
                    <div>
                        <label className={`block text-sm font-medium mb-2 ${
                            isDark ? 'text-zinc-300' : 'text-zinc-700'
                        }`}>
                            {tUi("端口号")}</label>
                        <input
                            type="number"
                            value={port}
                            onChange={(e) => setPort(parseInt(e.target.value) || 9528)}
                            disabled={isRunning}
                            className={`w-full px-3 py-2 rounded border ${
                                isDark 
                                    ? 'bg-zinc-800 border-zinc-700 text-white' 
                                    : 'bg-white border-zinc-300 text-zinc-900'
                            } ${isRunning ? 'opacity-50 cursor-not-allowed' : ''}`}
                        />
                    </div>

                    {/* 控制按钮 */}
                    <div className="flex gap-3">
                        <button
                            onClick={startServer}
                            disabled={isRunning || loading}
                            className={`flex-1 flex items-center justify-center gap-2 px-4 py-2 rounded font-medium transition-colors ${
                                isRunning || loading
                                    ? 'bg-zinc-600 text-zinc-400 cursor-not-allowed'
                                    : 'bg-green-600 hover:bg-green-700 text-white'
                            }`}
                        >
                            <Play size={16} />
                            {tUi("启动服务器")}</button>

                        <button
                            onClick={stopServer}
                            disabled={!isRunning || loading}
                            className={`flex-1 flex items-center justify-center gap-2 px-4 py-2 rounded font-medium transition-colors ${
                                !isRunning || loading
                                    ? 'bg-zinc-600 text-zinc-400 cursor-not-allowed'
                                    : 'bg-red-600 hover:bg-red-700 text-white'
                            }`}
                        >
                            <Square size={16} />
                            {tUi("停止服务器")}</button>

                        <button
                            onClick={checkStatus}
                            disabled={loading}
                            className={`px-4 py-2 rounded font-medium transition-colors ${
                                isDark
                                    ? 'bg-zinc-700 hover:bg-zinc-600 text-white'
                                    : 'bg-zinc-200 hover:bg-zinc-300 text-zinc-900'
                            }`}
                        >
                            <RefreshCw size={16} />
                        </button>
                    </div>

                    {/* 测试按钮 */}
                    <button
                        onClick={testSaveFile}
                        disabled={!isRunning || loading}
                        className={`w-full px-4 py-2 rounded font-medium transition-colors ${
                            !isRunning || loading
                                ? 'bg-zinc-600 text-zinc-400 cursor-not-allowed'
                                : isDark
                                    ? 'bg-blue-600 hover:bg-blue-700 text-white'
                                    : 'bg-blue-500 hover:bg-blue-600 text-white'
                        }`}
                    >
                        {tUi("测试保存文件")}</button>

                    {/* 消息显示 */}
                    {message && (
                        <div className={`p-3 rounded text-sm ${
                            isDark ? 'bg-zinc-800 text-zinc-300' : 'bg-zinc-100 text-zinc-700'
                        }`}>
                            {message}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

export default LocalServerTestPanel;
