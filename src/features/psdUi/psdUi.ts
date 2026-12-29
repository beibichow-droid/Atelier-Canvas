import { convertFileSrc, invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { appLocalDataDir, documentDir, join, sep } from '@tauri-apps/api/path';
import { getDownloadDirectory } from '../../utils/nativeStore';

export type PsdUiAnchor = {
    preset: string;
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    pivotX: number;
    pivotY: number;
};

export type PsdUiText = {
    content: string; font?: string; size?: number; color?: string; align?: string; box?: boolean;
    outline?: { color?: string; size?: number };
};

export type PsdUiNode = {
    type: 'group' | 'image' | 'text'; name: string; visible?: boolean; button?: boolean; opacity?: number; src?: number;
    /** PSD 画布像素 [左, 上, 右, 下]；组没有，由子节点合并。 */
    bbox?: number[];
    localRect?: [number, number, number, number];
    gameSize?: [number, number];
    file?: string; layers?: number[]; hide?: number[];
    nineSlice?: 'auto' | number[] | null;
    nineSliceSource?: string;
    nineSliceHint?: number[];
    role?: string;
    anchor?: PsdUiAnchor;
    artboard?: number;
    artboardRoot?: boolean;
    clip?: number[];
    clipped?: boolean;
    exportMode?: 'image' | 'solid' | 'slot';
    /** 动态内容占位（技能图标/头像/立绘）：不导出贴图，Unity 生成空 Image。 */
    slot?: boolean;
    slotKind?: string;
    slotReason?: string;
    /** 导出时进入这些智能对象隐藏文字（可本地化文字转 TMP）。 */
    soHide?: number[];
    fillZero?: number[];
    fromSmartObject?: boolean;
    solidColor?: string;
    atlasGroup?: 'atlas' | 'large' | 'big' | 'solid';
    aiReason?: string;
    overrideSource?: string;
    text?: PsdUiText; children?: PsdUiNode[];
};

export type PsdUiArtboard = {
    id: number;
    name: string;
    bbox: [number, number, number, number];
    canvas: [number, number];
    scale: number;
    visible?: boolean;
    preview: string;
};

export type PsdUiNineSliceRules = {
    minSize: number;
    minSaving: number;
    tolerance: number;
    keepCenter: number;
    shrinkManual: boolean;
};

export type PsdUiRules = {
    referenceResolution: [number, number];
    matchMode: 'width' | 'height' | 'fit';
    exportScaleMode: 'reference' | 'raw';
    align4: boolean;
    maxAtlasSize: number;
    bigTextureSize: number;
    minTouchSize: number;
    minFontSize: number;
    autoNineSlice: boolean;
    solidColorOpt: boolean;
    nineSlice: PsdUiNineSliceRules;
};

export const DEFAULT_PSD_UI_RULES: PsdUiRules = {
    referenceResolution: [750, 1334],
    matchMode: 'width',
    exportScaleMode: 'reference',
    align4: true,
    maxAtlasSize: 512,
    bigTextureSize: 1024,
    minTouchSize: 44,
    minFontSize: 18,
    autoNineSlice: true,
    solidColorOpt: true,
    nineSlice: {
        minSize: 44,
        minSaving: 0.25,
        tolerance: 4,
        keepCenter: 4,
        shrinkManual: true,
    },
};

export type PsdUiAuditStats = {
    totalNodes: number;
    images: number;
    texts: number;
    buttons: number;
    groups: number;
    nineSlice: number;
    solidColor: number;
    slots?: number;
    bigTextures: number;
    largeAtlasWarnings: number;
    estimatedAtlasPixels: number;
    estimatedSavedPixels: number;
    estimatedAtlasSheets: number;
    estimatedVramMB: number;
};

export type PsdUiAuditIssue = {
    severity: 'error' | 'warn' | 'info';
    code: string;
    src?: number;
    artboard?: number;
    name: string;
    message: string;
    quickFix?: { action: string; label: string };
};

export type PsdUiAudit = {
    summary: PsdUiAuditStats;
    byArtboard: Record<string, PsdUiAuditStats>;
    issues: PsdUiAuditIssue[];
};

export type PsdUiPlan = {
    version?: number;
    psd: string;
    canvas: [number, number];
    artboards?: PsdUiArtboard[];
    rules?: PsdUiRules;
    nodes: PsdUiNode[];
    warnings: string[];
    unityAudit?: PsdUiAudit;
    /** 游戏切图规范 Markdown（工作目录 game_rules.md 或内置 game_ui_rules.md），供 LLM 识别使用。 */
    gameRules?: string;
};

export type PsdUiOverrideEntry = {
    tags?: string;
    name?: string;
    file?: string;
    exportMode?: 'auto' | 'merge' | 'group' | 'img' | 'solid' | 'skip' | 'text' | 'slot';
    /** true：去掉图里的文字（含智能对象内文字）改 TMP；false：保留为艺术字。 */
    hideText?: boolean;
    slotKind?: string;
    mirror?: 'h' | 'v' | 'off' | false;
    button?: boolean;
    nineSlice?: 'auto' | number[] | false | null;
    anchor?: string;
    role?: string;
    solidColor?: string;
    reason?: string;
    source?: 'manual' | 'ai' | 'agent';
};

export type PsdUiOverrides = Record<string, string | PsdUiOverrideEntry>;

export type PsdStructureNode = {
    id: number;
    name: string;
    kind: string;
    visible: boolean;
    bbox: number[];
    opacity: number;
    blend?: string;
    fillOpacity?: number;
    hasMask?: boolean;
    clips?: number[];
    fx?: { type: string; size?: number; color?: string; opacity?: number }[];
    solidColor?: string;
    shape?: { type: string; radii?: Record<string, number> };
    text?: { content: string; font?: string; size?: number; color?: string; multiColor?: boolean };
    children?: PsdStructureNode[];
};

export type PsdStructure = {
    psd: string;
    canvas: [number, number];
    dpi: number;
    artboards?: PsdUiArtboard[];
    tree: PsdStructureNode[];
};

export type PsdUiJob = {
    workdir: string;
    plan: PsdUiPlan;
    overrides: PsdUiOverrides;
    rules: PsdUiRules;
};

export const psdUiName = (path: string) =>
    (path.split(/[\\/]/).pop() || 'psd').replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|\s]/g, '_');

/** 调用 Rust 命令，并把 `psd-ui-<id>` 事件逐行回传给 progress。 */
async function withProgress<T>(command: string, payload: Record<string, unknown>, progress?: (message: string) => void): Promise<T> {
    if (!isTauri()) throw new Error('PSD 拆图需要 Windows 桌面版');
    const requestId = crypto.randomUUID();
    const unlisten = progress ? await listen<{ message: string }>(`psd-ui-${requestId}`, event => progress(event.payload.message)) : () => {};
    try { return await invoke<T>(command, { requestId, ...payload }); }
    catch (error) { throw new Error(error instanceof Error ? error.message : String(error)); }
    finally { unlisten(); }
}

type RunResult = { plan: PsdUiPlan; overrides?: PsdUiOverrides; rules?: Partial<PsdUiRules> };

function mergeRules(base: PsdUiRules, extra?: Partial<PsdUiRules> | null): PsdUiRules {
    if (!extra) return { ...base, nineSlice: { ...base.nineSlice } };
    return {
        ...base,
        ...extra,
        referenceResolution: extra.referenceResolution?.length === 2 ? extra.referenceResolution : base.referenceResolution,
        nineSlice: { ...base.nineSlice, ...(extra.nineSlice || {}) },
    };
}

/** 读图层 / 生成方案：调用拆图命令行，Rust 直接带回 plan.json + overrides + rules。 */
export async function psdUiRun(args: string[], progress?: (message: string) => void): Promise<RunResult> {
    return withProgress<RunResult>('psd_ui_run', { args }, progress);
}

export async function psdUiWorkdir(psdPath: string) {
    return join(await appLocalDataDir(), 'psd-ui', psdUiName(psdPath));
}

/** 阶段 1：几秒内读出图层结构并生成拆分方案。 */
export async function inspectPsd(psdPath: string, progress?: (message: string) => void): Promise<PsdUiJob> {
    const workdir = await psdUiWorkdir(psdPath);
    const res = await psdUiRun(['inspect', psdPath, '--out', workdir], progress);
    const overrides = res.overrides ?? await readJsonFileOrEmpty<PsdUiOverrides>(await join(workdir, 'overrides.json'), {}).catch(() => ({}));
    const savedRules = res.rules ?? await readJsonFileOrEmpty<Partial<PsdUiRules>>(await join(workdir, 'rules.json'), {}).catch(() => ({}));
    return {
        workdir,
        plan: res.plan,
        overrides,
        rules: mergeRules(DEFAULT_PSD_UI_RULES, res.plan.rules || savedRules),
    };
}

/** 修改识别结果：写入 overrides 后重建方案。 */
export async function rebuildPlan(workdir: string, progress?: (message: string) => void): Promise<PsdUiPlan> {
    return (await psdUiRun(['plan', workdir], progress)).plan;
}

function isMissingCommandError(error: unknown): boolean {
    const msg = error instanceof Error ? error.message : String(error);
    return /command\s+.*not\s+found|not\s+allowed/i.test(msg);
}

async function readJsonFileOrEmpty<T>(filePath: string, fallback: T): Promise<T> {
    const { exists, readTextFile } = await import('@tauri-apps/plugin-fs');
    if (!(await exists(filePath))) return fallback;
    try {
        return JSON.parse(await readTextFile(filePath)) as T;
    } catch {
        return fallback;
    }
}

/** 读取工作目录的原始 structure.json、overrides.json 与 rules.json（供 AI 识别与编辑）。
 *  若运行中的桌面端尚未重编新 Rust 命令，自动回退到 plugin-fs 直接读写。 */
export async function readPsdUiState(workdir: string): Promise<{ structure: PsdStructure; overrides: PsdUiOverrides; rules: Partial<PsdUiRules> }> {
    if (!isTauri()) throw new Error('PSD 拆图需要 Windows 桌面版');
    try {
        return await invoke('psd_ui_read_state', { workdir });
    } catch (error) {
        if (!isMissingCommandError(error)) throw error;
        const { readTextFile } = await import('@tauri-apps/plugin-fs');
        const structure = JSON.parse(await readTextFile(await join(workdir, 'structure.json'))) as PsdStructure;
        const overrides = await readJsonFileOrEmpty<PsdUiOverrides>(await join(workdir, 'overrides.json'), {});
        const rules = await readJsonFileOrEmpty<Partial<PsdUiRules>>(await join(workdir, 'rules.json'), {});
        return { structure, overrides, rules };
    }
}

/** 保存 overrides.json / rules.json 并立刻重建 plan.json。
 *  若运行中的桌面端尚未重编新 Rust 命令，自动回退到 plugin-fs 写文件 + psd_ui_run(['plan', workdir])。 */
export async function savePsdUiConfig(
    workdir: string,
    patch: { overrides?: PsdUiOverrides; rules?: PsdUiRules },
    progress?: (message: string) => void,
): Promise<{ plan: PsdUiPlan; overrides: PsdUiOverrides; rules: PsdUiRules }> {
    try {
        const res = await withProgress<{ plan: PsdUiPlan; overrides?: PsdUiOverrides; rules?: Partial<PsdUiRules> }>(
            'psd_ui_save_config',
            { workdir, overrides: patch.overrides ?? null, rules: patch.rules ?? null },
            progress,
        );
        return {
            plan: res.plan,
            overrides: res.overrides || {},
            rules: mergeRules(DEFAULT_PSD_UI_RULES, res.plan.rules || res.rules),
        };
    } catch (error) {
        if (!isMissingCommandError(error)) throw error;
        const { writeTextFile } = await import('@tauri-apps/plugin-fs');
        if (patch.overrides !== undefined) {
            await writeTextFile(await join(workdir, 'overrides.json'), JSON.stringify(patch.overrides, null, 2));
        }
        if (patch.rules !== undefined) {
            await writeTextFile(await join(workdir, 'rules.json'), JSON.stringify(patch.rules, null, 2));
        }
        const res = await psdUiRun(['plan', workdir], progress);
        const savedOv = patch.overrides ?? (await readJsonFileOrEmpty<PsdUiOverrides>(await join(workdir, 'overrides.json'), {}));
        const savedRules = patch.rules ?? (await readJsonFileOrEmpty<Partial<PsdUiRules>>(await join(workdir, 'rules.json'), {}));
        return {
            plan: res.plan,
            overrides: savedOv,
            rules: mergeRules(DEFAULT_PSD_UI_RULES, res.plan.rules || savedRules),
        };
    }
}

/** plan 文件名 → 去重后实际保留的 PNG 与它在画布上的范围 [左, 上, 右, 下]（含描边发光与九宫格信息）。 */
export type PsdUiSpriteEntry = {
    file: string;
    bounds: number[] | null;
    border?: number[] | null;
    origSize?: [number, number] | null;
    finalSize?: [number, number] | null;
    sliceMode?: string;
    savedPct?: number;
    atlasGroup?: string;
    /** 对称大图只导出一半：h=左半张（右侧镜像），v=上半张（下方镜像）。 */
    mirror?: { axis: 'h' | 'v'; fullSize: [number, number]; overlap: number } | null;
    /** 透明补边像素 [左, 上, 右, 下]（4px 对齐 / 同套图标统一尺寸）。 */
    padLTRB?: [number, number, number, number] | null;
    format?: 'png' | 'jpg';
    iconSet?: string | null;
};
export type PsdUiSprites = Record<string, PsdUiSpriteEntry>;

export type PsdUiExportStats = {
    uniqueSprites?: number;
    dedupedSprites?: number;
    nineSlicedSprites?: number;
    savedPixelsPct?: number;
    mirroredSprites?: number;
    jpgSprites?: number;
    iconSets?: number;
    align4?: boolean;
    exportScaleMode?: string;
    referenceResolution?: [number, number];
};

export type PsdUiArtboardManifest = { id: number; name: string; manifest: string };

/** 切图结果：manifest 路径 + 实际输出目录 + 切图表 + 统计信息。 */
export type PsdUiExport = {
    manifest: string;
    outDir?: string;
    spriteMap: PsdUiSprites;
    stats?: PsdUiExportStats;
    artboardManifests?: PsdUiArtboardManifest[];
};

/** 解析画布设置的下载目录，并在其下生成本次切图文件夹路径（<下载目录>/<名称>）。 */
export async function resolvePsdUiExportDir(folderName: string): Promise<string> {
    const { path: saved, isAbsolute } = getDownloadDirectory();
    const baseDir = isAbsolute ? saved : await join(await documentDir(), saved || 'Qiaodoumayi_Media');
    return join(baseDir, psdUiName(folderName || 'psd_ui'));
}

function normPath(p: string): string {
    return p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

/** 兼容尚未重启旧 Rust 二进制的场景：若导出仍落盘在 workdir，则镜像到画布下载目录并修正 manifest 内的 spriteDir。 */
async function mirrorExportToOutDir(workdir: string, targetDir: string, res: PsdUiExport): Promise<PsdUiExport> {
    const { copyFile, exists, mkdir, readDir, readTextFile, writeTextFile } = await import('@tauri-apps/plugin-fs');
    const dstSprites = await join(targetDir, 'Sprites');
    await mkdir(dstSprites, { recursive: true });

    const srcSprites = await join(workdir, 'Sprites');
    if (await exists(srcSprites)) {
        const entries = await readDir(srcSprites);
        for (const ent of entries) {
            if (ent.isFile && ent.name) {
                await copyFile(await join(srcSprites, ent.name), await join(dstSprites, ent.name));
            }
        }
    }

    for (const extra of ['contact.png', 'plan.md']) {
        const src = await join(workdir, extra);
        if (await exists(src)) {
            await copyFile(src, await join(targetDir, extra));
        }
    }

    const dstSpriteForward = dstSprites.replace(/\\/g, '/');
    const artboardManifests: PsdUiArtboardManifest[] = [];
    if (res.artboardManifests?.length) {
        const dstAbDir = await join(targetDir, 'artboards');
        await mkdir(dstAbDir, { recursive: true });
        for (const am of res.artboardManifests) {
            if (!(await exists(am.manifest))) continue;
            const fileName = am.manifest.split(/[\\/]/).pop() || `${psdUiName(am.name)}.manifest.json`;
            const dstFile = await join(dstAbDir, fileName);
            const raw = JSON.parse(await readTextFile(am.manifest)) as Record<string, unknown>;
            raw.spriteDir = dstSpriteForward;
            await writeTextFile(dstFile, JSON.stringify(raw, null, 1));
            artboardManifests.push({ ...am, manifest: dstFile.replace(/\\/g, '/') });
        }
    }

    const dstManifest = await join(targetDir, 'manifest.json');
    if (await exists(res.manifest)) {
        const raw = JSON.parse(await readTextFile(res.manifest)) as Record<string, unknown>;
        raw.spriteDir = dstSpriteForward;
        if (artboardManifests.length) raw.artboardManifests = artboardManifests;
        await writeTextFile(dstManifest, JSON.stringify(raw, null, 1));
    }

    return {
        ...res,
        manifest: dstManifest,
        outDir: targetDir,
        artboardManifests: artboardManifests.length ? artboardManifests : res.artboardManifests,
    };
}

/** 阶段 2：通过画布的 Photoshop 连接器切图（输出到画布设置的下载目录，支持单画板或全量导出）。 */
export async function exportPsd(
    workdir: string,
    progress?: (message: string) => void,
    artboardId?: number | null,
    outDir?: string | null,
): Promise<PsdUiExport> {
    const res = await withProgress<PsdUiExport>(
        'psd_ui_export',
        { workdir, artboardId: artboardId ?? null, outDir: outDir ?? null },
        progress,
    );
    if (outDir && normPath(res.outDir || res.manifest.replace(/[\\/][^\\/]+$/, '')) !== normPath(outDir)) {
        return mirrorExportToOutDir(workdir, outDir, res);
    }
    return { ...res, outDir: res.outDir || outDir || workdir };
}

export type PsdUiAssets = {
    preview: string;
    artboardPreview: (filename: string) => string;
    sprite: (file: string) => string;
};

/** 工作目录与切图输出目录的图片通过 asset 协议显示，需要先放行对应目录。
 *  version 防止重新读取或重新切图后显示浏览器缓存里的旧图。 */
export async function workdirAssets(workdir: string, version: number, spriteRoot?: string | null): Promise<PsdUiAssets> {
    await invoke('allow_asset_protocol_directory', { path: workdir });
    const actualSpriteRoot = spriteRoot && normPath(spriteRoot) !== normPath(workdir) ? spriteRoot : workdir;
    if (actualSpriteRoot !== workdir) {
        await invoke('allow_asset_protocol_directory', { path: actualSpriteRoot });
    }
    const preview = await join(workdir, 'preview_full.png');
    const sprites = await join(actualSpriteRoot, 'Sprites');
    const dirPrefix = workdir.endsWith(sep()) ? workdir : workdir + sep();
    return {
        preview: `${convertFileSrc(preview)}?v=${version}`,
        artboardPreview: file => `${convertFileSrc(dirPrefix + file)}?v=${version}`,
        sprite: file => `${convertFileSrc(sprites + sep() + file)}?v=${version}`,
    };
}

export const openWorkdir = (path: string) => invoke('open_folder_in_explorer', { path });

/** 拖入的文件拿不到原路径，只能经 WebView 复制；超过这个大小改为打开文件选择框直接读原文件。 */
export const MAX_DROP_COPY_BYTES = 40 * 1024 * 1024;
