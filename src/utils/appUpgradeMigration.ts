/**
 * 应用升级迁移框架
 *
 * 目标：覆盖安装到新版本时，按版本号自动跑一组幂等迁移；
 * 不破坏用户的项目、API key、角色库、删除墓碑等关键数据。
 *
 * 设计：
 * 1) `__APP_VERSION__` 由 vite `define` 注入构建时的 package.json#version。
 *    `__BUILD_ID__` 由 vite `define` 注入构建时间戳（dev 下固定为 'dev'）。
 *    版本号或构建 ID 任一变化都视为升级，所以同一个 3.4.2 重打包覆盖安装也会触发迁移。
 *    若变体配置漏掉 define，运行时回退到 'unknown'，迁移仍按 last-seen 驱动。
 * 2) localStorage 记录三个 key：
 *      - `qiaodoumayi_app_version`：上次启动时见到的版本号
 *      - `qiaodoumayi_app_build_id`：上次启动时见到的构建 ID
 *      - `qiaodoumayi_app_migrations_done`：已跑过的 migration id 列表
 * 3) 注册表 `MIGRATIONS` 是一个有序数组，按 id 唯一去重；
 *    `runOnce: true` 的 migration 仅按 id 跑一次，跨版本不重复；
 *    `everyUpgrade: true` 的 migration 在每次升级（版本号或构建 ID 变化）时都会跑。
 * 4) 入口 `runAppUpgradeMigrationsOnStartup()` 在挂载后 idle 调用，
 *    所有具体步骤异常都被捕获，绝不阻塞 UI。
 */

import { historySelfHealAllOnStartup } from './historySelfHeal';
import { runUpgradeCleanup } from './upgradeCleanup';

const APP_VERSION_KEY = 'qiaodoumayi_app_version';
const APP_BUILD_ID_KEY = 'qiaodoumayi_app_build_id';
const MIGRATIONS_DONE_KEY = 'qiaodoumayi_app_migrations_done';

/** 构建时注入的版本号；缺失时回退（dev 旧配置或第三方变体） */
function readBuildVersion(): string {
    try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const v = (typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '') as string;
        return v && typeof v === 'string' ? v : 'unknown';
    } catch {
        return 'unknown';
    }
}

/** 构建时注入的「构建 ID」（生产为 Date.now()，dev 为 'dev'） */
function readBuildId(): string {
    try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const v = (typeof __BUILD_ID__ !== 'undefined' ? __BUILD_ID__ : '') as string;
        return v && typeof v === 'string' ? v : 'unknown';
    } catch {
        return 'unknown';
    }
}

function readLastSeenVersion(): string {
    try {
        return localStorage.getItem(APP_VERSION_KEY) || '';
    } catch {
        return '';
    }
}

function writeLastSeenVersion(version: string): void {
    try {
        localStorage.setItem(APP_VERSION_KEY, version);
    } catch {
        /* 配额不足时忽略，下次启动会再写一次 */
    }
}

function readLastSeenBuildId(): string {
    try {
        return localStorage.getItem(APP_BUILD_ID_KEY) || '';
    } catch {
        return '';
    }
}

function writeLastSeenBuildId(buildId: string): void {
    try {
        localStorage.setItem(APP_BUILD_ID_KEY, buildId);
    } catch {
        /* 同上 */
    }
}

function readDoneSet(): Set<string> {
    try {
        const raw = localStorage.getItem(MIGRATIONS_DONE_KEY);
        if (!raw) return new Set();
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return new Set(parsed.map(String));
        return new Set();
    } catch {
        return new Set();
    }
}

function writeDoneSet(set: Set<string>): void {
    try {
        localStorage.setItem(MIGRATIONS_DONE_KEY, JSON.stringify([...set]));
    } catch {
        /* 即便写不进去也不影响功能：下次启动顶多重跑一遍幂等任务 */
    }
}

export interface UpgradeContext {
    /** 上次启动时看到的版本号；首次安装为空字符串 */
    previousVersion: string;
    /** 当前构建版本号（package.json#version） */
    currentVersion: string;
    /** 上次启动时的构建 ID（生产为构建时间戳；首次安装为空） */
    previousBuildId: string;
    /** 当前构建 ID（生产为 Date.now()，dev 为 'dev'） */
    currentBuildId: string;
    /** 是否首次安装（previousVersion 与 previousBuildId 都为空） */
    isFreshInstall: boolean;
    /**
     * 是否检测到升级（覆盖安装/降级/同版本号重打包都算 true）。
     * 触发条件：版本号变化 OR 构建 ID 变化。
     */
    isVersionChanged: boolean;
}

interface MigrationDef {
    /** 唯一 id，写入 done 集合用 */
    id: string;
    /** 描述文字，仅供日志 */
    desc: string;
    /**
     * 仅按 id 跑一次（跨版本不会重跑）。
     * 适合「老数据格式 -> 新数据格式」这类一次性转换。
     */
    runOnce?: boolean;
    /**
     * 每次版本变化都跑一次。done 集合不会拦截。
     * 适合「manifest 全量自检 / 缩略图修复」这类幂等任务。
     */
    everyUpgrade?: boolean;
    run: (ctx: UpgradeContext) => Promise<void>;
}

/**
 * 升级迁移注册表（按声明顺序执行）。
 * 后续新增功能时在此追加，老用户首启动会自动补跑。
 */
const MIGRATIONS: MigrationDef[] = [
    {
        id: 'common_cleanup_v1',
        desc: '修剪过期价格表 / 删除墓碑 / 内存解析缓存',
        everyUpgrade: true,
        run: async () => {
            await runUpgradeCleanup();
        },
    },
    {
        id: 'history_self_heal_v1',
        desc: '历史项 timestamp/缩略图/参考图自愈',
        everyUpgrade: true,
        run: async () => {
            await historySelfHealAllOnStartup();
        },
    },
    {
        id: 'manifest_full_prune_v1',
        desc: '资源缓存 manifest 全量幽灵条目清理',
        everyUpgrade: true,
        run: async () => {
            try {
                const { localCacheManager, ensureCacheRootReadyForWrite } = await import(
                    '../hooks/useCacheDirectory'
                );
                const ready = localCacheManager.isAvailable() || (await ensureCacheRootReadyForWrite());
                if (!ready) return;
                await localCacheManager.ensureManifestLoaded();
                await localCacheManager.pruneMissingManifestAssets({ force: true, concurrency: 24 });
            } catch (e) {
                console.warn('[appUpgradeMigration] manifest prune skipped:', e);
            }
        },
    },
];

/** 串行跑一组迁移；任何一项失败都不影响其余 */
async function runMigrations(ctx: UpgradeContext, done: Set<string>): Promise<{ ran: string[]; skipped: string[] }> {
    const ran: string[] = [];
    const skipped: string[] = [];

    for (const def of MIGRATIONS) {
        const alreadyDone = done.has(def.id);

        // runOnce: 只看 done 集合
        // everyUpgrade: 仅在版本变化时执行（首次安装也算变化）
        // 都未声明：默认按 runOnce 处理，确保未来追加迁移时安全
        const shouldRun = def.everyUpgrade
            ? ctx.isVersionChanged
            : !alreadyDone;

        if (!shouldRun) {
            skipped.push(def.id);
            continue;
        }

        try {
            await def.run(ctx);
            done.add(def.id);
            ran.push(def.id);
            console.log(`[appUpgradeMigration] ✅ ${def.id}: ${def.desc}`);
        } catch (e) {
            console.warn(`[appUpgradeMigration] ❌ ${def.id} failed:`, e);
        }
    }

    return { ran, skipped };
}

let runOncePromise: Promise<void> | null = null;

/**
 * 启动后 idle 阶段调用一次（main.tsx 已挂载 React 后）。
 * 多次调用合并为同一个 Promise，安全幂等。
 */
export function runAppUpgradeMigrationsOnStartup(): Promise<void> {
    if (runOncePromise) return runOncePromise;

    runOncePromise = (async () => {
        const currentVersion = readBuildVersion();
        const currentBuildId = readBuildId();
        const previousVersion = readLastSeenVersion();
        const previousBuildId = readLastSeenBuildId();
        const isFreshInstall = !previousVersion && !previousBuildId;

        // 升级判定：版本号变化 OR 构建 ID 变化。
        // dev 下 buildId 固定为 'dev'，HMR/刷新场景不会被错认为升级。
        const versionDiffers = previousVersion !== currentVersion;
        const buildDiffers =
            currentBuildId !== 'dev' && previousBuildId !== currentBuildId;
        const isVersionChanged = versionDiffers || buildDiffers || isFreshInstall;

        const ctx: UpgradeContext = {
            currentVersion,
            previousVersion,
            currentBuildId,
            previousBuildId,
            isFreshInstall,
            isVersionChanged,
        };

        if (!isVersionChanged) {
            // 没有版本变化时，仍允许 runOnce 类迁移补跑（已注册但 done 集合里没有）
            const done = readDoneSet();
            const hasUnseenRunOnce = MIGRATIONS.some(
                (m) => !m.everyUpgrade && !done.has(m.id)
            );
            if (!hasUnseenRunOnce) return;
        }

        console.log(
            `[appUpgradeMigration] start: ${previousVersion || '<fresh>'} (build ${
                previousBuildId || '<fresh>'
            }) -> ${currentVersion} (build ${currentBuildId})`
        );

        const done = readDoneSet();
        const { ran, skipped } = await runMigrations(ctx, done);

        writeDoneSet(done);
        writeLastSeenVersion(currentVersion);
        writeLastSeenBuildId(currentBuildId);

        console.log(
            `[appUpgradeMigration] done. ran=${ran.length} skipped=${skipped.length}`
        );
    })().catch((e) => {
        console.warn('[appUpgradeMigration] unexpected error:', e);
    });

    return runOncePromise;
}

/** 仅供调试：读取当前注册的所有迁移描述 */
export function listMigrations(): Array<{ id: string; desc: string }> {
    return MIGRATIONS.map(({ id, desc }) => ({ id, desc }));
}
