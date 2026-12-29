/**
 * 应用升级时的「通用清理」清单
 *
 * 设计原则：
 * 1) 只清能在线重建的缓存（价格表、临时去重索引、内存 resolved 缓存等）。
 * 2) 不动用户数据（API key、项目 nodes/connections、角色库、删除墓碑等）。
 * 3) 每一步都是幂等的，调用顺序无关；任意步骤失败都不影响其余。
 *
 * 由 `appUpgradeMigration.ts` 在版本变化时调用。
 */

/** 修剪墓碑表的安全上限（与 historyPersistence 内 MAX_DELETED_* 一致或略小） */
const SAFE_DELETED_IDS_MAX = 4000;
const SAFE_DELETED_URLS_MAX = 6000;

/** 安全删除一个 localStorage key（key 不存在或写入失败都不报错） */
function safeRemove(key: string): void {
    try {
        if (typeof localStorage === 'undefined') return;
        if (localStorage.getItem(key) == null) return;
        localStorage.removeItem(key);
    } catch {
        /* 忽略 */
    }
}

/** 价格表 / 接口探活 / 模型清单等可在线重建的缓存 */
function clearOnlineRebuildableCaches(): void {
    const keys = [
        'qiaodoumayi_platform_pricing_cache',
        'qiaodoumayi_platform_pricing_cache_v1',
        'qiaodoumayi_platform_pricing_cache_v2',
        'qiaodoumayi_seedance_models_cache',
        'qiaodoumayi_volc_models_cache',
        'qiaodoumayi_runninghub_models_cache',
        // 模型连通性测试结果（启动后会重新拉取）
        'qiaodoumayi_api_test_results',
        'qiaodoumayi_api_test_results_v1',
    ];
    for (const k of keys) safeRemove(k);
}

/**
 * 修剪「删除墓碑」表：保留最近的若干条。
 * 不能整表清空，否则用户已删的项目可能被云端反扫拉回。
 */
function trimDeletedTombstones(): void {
    const trim = (key: string, max: number) => {
        try {
            const raw = localStorage.getItem(key);
            if (!raw) return;
            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) {
                // 老格式异常，整表丢弃比留着更安全（只是丢了"已删除"的去重，可重建）
                localStorage.removeItem(key);
                return;
            }
            if (parsed.length <= max) return;
            const trimmed = parsed.slice(parsed.length - max);
            localStorage.setItem(key, JSON.stringify(trimmed));
            console.log(
                `[upgradeCleanup] trimmed ${key}: ${parsed.length} -> ${trimmed.length}`
            );
        } catch (e) {
            console.warn('[upgradeCleanup] trim tombstone failed:', key, e);
        }
    };

    trim('qiaodoumayi_history_deleted_ids', SAFE_DELETED_IDS_MAX);
    trim('qiaodoumayi_history_deleted_urls', SAFE_DELETED_URLS_MAX);
}

/**
 * 全局 OSS 上传去重索引：仅保留最近 30 天的记录。
 * 索引项老化后留着只会让"重传判错"概率增加。
 */
function pruneGlobalOssUploadDedup(): void {
    try {
        const key = 'qiaodoumayi_global_oss_upload_dedup_v1';
        const raw = localStorage.getItem(key);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return;

        const now = Date.now();
        const KEEP_MS = 30 * 24 * 60 * 60 * 1000;

        // 索引值可能是 { url, ts } 也可能就是 number，做兼容
        const next: Record<string, unknown> = {};
        let trimmed = 0;
        let kept = 0;
        for (const [k, v] of Object.entries(parsed)) {
            const ts =
                typeof v === 'number'
                    ? v
                    : v && typeof v === 'object' && typeof (v as { ts?: number }).ts === 'number'
                      ? (v as { ts: number }).ts
                      : 0;
            if (ts && now - ts <= KEEP_MS) {
                next[k] = v;
                kept++;
            } else {
                trimmed++;
            }
        }

        if (trimmed > 0) {
            localStorage.setItem(key, JSON.stringify(next));
            console.log(
                `[upgradeCleanup] pruned global OSS upload dedup: kept=${kept}, dropped=${trimmed}`
            );
        }
    } catch (e) {
        console.warn('[upgradeCleanup] prune global OSS dedup failed:', e);
    }
}

/** 内存中的「历史列表已解析 URL 缓存」清掉，避免老路径残留（启动时本来就是空，这里是兜底） */
async function clearHistoryListResolvedCache(): Promise<void> {
    try {
        const m = await import('./historyListResolvedCache');
        if (typeof m.clearHistoryListResolvedCache === 'function') {
            m.clearHistoryListResolvedCache();
        }
    } catch {
        /* 模块缺失时忽略 */
    }
}

/** 模型设置内存缓存：升级后重新从磁盘读，避免老结构残留 */
async function reloadModelSettingsFromDisk(): Promise<void> {
    try {
        const m = await import('../config');
        if (m && m.apiConfigManager && typeof m.apiConfigManager.reloadFromStorage === 'function') {
            m.apiConfigManager.reloadFromStorage();
        }
    } catch {
        /* 不强依赖 */
    }
}

/**
 * 主入口：升级时跑的所有「通用清理」，按互不依赖的顺序串行。
 */
export async function runUpgradeCleanup(): Promise<void> {
    clearOnlineRebuildableCaches();
    trimDeletedTombstones();
    pruneGlobalOssUploadDedup();
    await clearHistoryListResolvedCache();
    await reloadModelSettingsFromDisk();
}
