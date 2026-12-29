/** 画布功能 → 清理缓存：画布黑白屏 / 卡顿时清掉 WebView2 缓存，重启后生效。 */
import React, { useCallback, useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { SettingsPreferenceRow } from '../settings/SettingsPreferenceRow';
import { isTauriEnvironment } from '../../utils/tauriProxy';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';

interface CacheItem {
    name: string;
    bytes: number;
    deep: boolean;
}

interface CacheStatus {
    supported: boolean;
    items: CacheItem[];
    last: { deep: boolean; freedBytes: number; failed: string[]; finishedAt: number } | null;
}

type Mode = 'basic' | 'deep';

function formatBytes(bytes: number): string {
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
    return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export const WebviewCacheCleanupToolCard: React.FC = () => {
    useUiLanguage();
    const desktop = isTauriEnvironment();
    const [status, setStatus] = useState<CacheStatus | null>(null);
    const [loading, setLoading] = useState(false);
    const [armed, setArmed] = useState<Mode | null>(null);
    const [error, setError] = useState('');

    const refresh = useCallback(async () => {
        if (!desktop) return;
        setLoading(true);
        try {
            setStatus(await invoke<CacheStatus>('webview_cache_status'));
        } catch (e) {
            setError(String(e));
        } finally {
            setLoading(false);
        }
    }, [desktop]);

    useEffect(() => { void refresh(); }, [refresh]);

    const run = async (mode: Mode) => {
        if (armed !== mode) {
            setArmed(mode);
            return;
        }
        setError('');
        try {
            await invoke('webview_cache_schedule_cleanup', { deep: mode === 'deep' });
        } catch (e) {
            setArmed(null);
            setError(String(e));
        }
    };

    const sum = (deep: boolean) => (status?.items ?? []).filter((item) => item.deep === deep).reduce((n, item) => n + item.bytes, 0);
    const usable = desktop && status?.supported === true;
    const last = status?.last;
    const button = (mode: Mode, label: string) => (
        <button
            type="button"
            onClick={() => void run(mode)}
            onBlur={() => setArmed((current) => (current === mode ? null : current))}
            disabled={!usable}
            className={`settings-pill-btn${armed === mode ? ' settings-pill-btn-danger' : ''}`}
        >
            {armed === mode ? tUi("确认并重启") : label}
        </button>
    );

    return (
        <div className="canvas-tool-sheet">
            <SettingsPreferenceRow
                title={tUi("常规清理")}
                description={usable
                    ? tUi("清除网页缓存、脚本编译缓存、GPU 着色器缓存与 Service Worker（当前 {0}）。画布打开黑白屏或卡顿时先试这个，项目与设置不受影响。", loading && !status ? '…' : formatBytes(sum(false)))
                    : tUi("仅 Windows 桌面版可用。")}
                action={button('basic', tUi("清理并重启"))}
            />
            <SettingsPreferenceRow
                title={tUi("深度清理")}
                description={tUi("在常规清理基础上再删除 IndexedDB 与网络数据（当前 {0}）。素材库、桌宠素材、灵感库等浏览器端数据会丢失，内置浏览器里的网站需重新登录。常规清理无效时再用。", loading && !status ? '…' : formatBytes(sum(true)))}
                action={button('deep', tUi("深度清理并重启"))}
            />
            <SettingsPreferenceRow
                title={tUi("说明")}
                description={error || (last
                    ? tUi("上次{0}释放 {1}{2}。", last.deep ? tUi("深度清理") : tUi("常规清理"), formatBytes(last.freedBytes), last.failed.length ? tUi("，未能删除：{0}", last.failed.join('、')) : '')
                    : tUi("清理需要关闭画布：点击后应用会退出，约 1 秒后自动重新打开并完成清理。请先保存正在编辑的内容。"))}
            />
        </div>
    );
};
