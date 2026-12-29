import { isElectronNativeShell, isTauriEnvironment } from '../utils/tauriProxy';

/** 设置页连接测试命令：桌面环境检查与代理错误提示，不依赖画布状态。 */
export async function testDesktopJimengSuperResConnection(url: string, apiKey: string): Promise<{ success: boolean; message?: string }> {
    const { testJimengSuperResConnection } = await import('../utils/jimengSuperResUrl');
    if (!isElectronNativeShell() && !isTauriEnvironment()) {
        return {
            success: false,
            message: '即梦智能超清需在 Tauri / Electron 桌面版中使用；纯浏览器无法连接内置代理。',
        };
    }
    try {
        return await testJimengSuperResConnection(url, apiKey);
    } catch (e) {
        const msg = e instanceof Error ? e.message : '连接失败';
        if (/failed to fetch|connection refused|econnrefused|err_connection_refused|network/i.test(msg)) {
            if (isElectronNativeShell()) {
                return {
                    success: false,
                    message: '内置即梦代理（127.0.0.1:9529）未响应。请完全退出 electron:dev 后重新运行。',
                };
            }
            if (isTauriEnvironment()) {
                return {
                    success: false,
                    message: '内置即梦代理（127.0.0.1:9529）未响应。请完全退出 tauri dev 后重新运行（Rust 主进程改动不能靠页面刷新）。',
                };
            }
        }
        return { success: false, message: msg };
    }
}

