import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ electron: vi.fn(), tauri: vi.fn(), probe: vi.fn() }));
vi.mock('../utils/tauriProxy', () => ({
    isElectronNativeShell: mocks.electron,
    isTauriEnvironment: mocks.tauri,
}));
vi.mock('../utils/jimengSuperResUrl', () => ({ testJimengSuperResConnection: mocks.probe }));

import { testDesktopJimengSuperResConnection } from './jimengSuperResConnectionTest';

beforeEach(() => {
    vi.resetAllMocks();
    mocks.electron.mockReturnValue(false);
    mocks.tauri.mockReturnValue(false);
});

describe('设置页即梦连接测试命令', () => {
    it('浏览器环境不发起探测', async () => {
        expect(await testDesktopJimengSuperResConnection('url', 'key')).toEqual({
            success: false,
            message: '即梦智能超清需在 Tauri / Electron 桌面版中使用；纯浏览器无法连接内置代理。',
        });
        expect(mocks.probe).not.toHaveBeenCalled();
    });

    it.each(['electron', 'tauri'] as const)('%s 原样传递参数与结果且只探测一次', async (shell) => {
        mocks[shell].mockReturnValue(true);
        const result = { success: true, message: '鉴权通过' };
        mocks.probe.mockResolvedValue(result);
        expect(await testDesktopJimengSuperResConnection('https://custom.example/', ' key ')).toBe(result);
        expect(mocks.probe).toHaveBeenCalledExactlyOnceWith('https://custom.example/', ' key ');
    });

    it.each([
        ['electron', 'Failed to fetch', '内置即梦代理（127.0.0.1:9529）未响应。请完全退出 electron:dev 后重新运行。'],
        ['tauri', 'ECONNREFUSED', '内置即梦代理（127.0.0.1:9529）未响应。请完全退出 tauri dev 后重新运行（Rust 主进程改动不能靠页面刷新）。'],
    ] as const)('%s 保留专属代理错误提示且不自动重试', async (shell, error, message) => {
        mocks[shell].mockReturnValue(true);
        mocks.probe.mockRejectedValue(new Error(error));
        expect(await testDesktopJimengSuperResConnection('url', 'key')).toEqual({ success: false, message });
        expect(mocks.probe).toHaveBeenCalledTimes(1);
    });

    it('业务失败结果原样返回，不改写成代理故障', async () => {
        mocks.tauri.mockReturnValue(true);
        const result = { success: false, message: 'AK/SK 鉴权失败' };
        mocks.probe.mockResolvedValue(result);
        expect(await testDesktopJimengSuperResConnection('url', 'key')).toBe(result);
    });

    it.each([[new Error('自定义错误'), '自定义错误'], ['非 Error 异常', '连接失败']])('保留其他异常的原有处理', async (error, message) => {
        mocks.tauri.mockReturnValue(true);
        mocks.probe.mockRejectedValue(error);
        expect(await testDesktopJimengSuperResConnection('url', 'key')).toEqual({ success: false, message });
    });
});
