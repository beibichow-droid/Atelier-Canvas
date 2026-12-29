import type { Dispatch, SetStateAction } from 'react';
import type { HistoryItem } from '../../types';
import { localModelCommand, type LocalModelStatus } from '../../services/localModels';
import { assetStore } from '../../utils/assetStore';
import { ensureHistorySqliteMigrated, persistHistoryToStorage } from '../../utils/historyPersistence';
import { isStorageTransactionActive } from '../../utils/cacheStorageGuard';
import { washImageSize } from '../imageWash/imageWash';
import {
    UPSCALE_CONFIG,
    UPSCALE_DEFAULTS,
    UPSCALE_MODES,
    UPSCALE_PRESETS,
    UPSCALE_SIZES,
    UPSCALE_STYLES,
    runUpscale,
    storeUpscaleResult,
    upscaleTarget,
    upscaleUnavailable,
    type UpscaleOptions,
} from './imageUpscale';

const DEFAULT_READONLY_ROOTS: string[] = [];

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
    return typeof value === 'number' && Number.isFinite(value)
        ? Math.min(max, Math.max(min, Math.round(value)))
        : fallback;
}

function clampUnit(value: unknown, fallback: number): number {
    return typeof value === 'number' && Number.isFinite(value)
        ? Math.min(1, Math.max(0, value))
        : fallback;
}

function inferImageMime(filePath: string): string {
    const lower = filePath.toLowerCase();
    if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
    if (lower.endsWith('.webp')) return 'image/webp';
    return 'image/png';
}

function normPathForPrefixCheck(raw: string): string {
    return raw.replace(/\//g, '\\').replace(/\\+/g, '\\').replace(/\\$/, '').toLowerCase();
}

/**
 * 纯函数校验：MCP 写出放大结果必须是绝对路径，且严禁写入受保护的只读源目录。
 */
export function assertSafeUpscaleOutputPath(
    outputPath: string,
    readonlyRoots: string[] = DEFAULT_READONLY_ROOTS,
): string {
    const trimmed = String(outputPath || '').trim();
    if (!trimmed) throw new Error('outputPath 不能为空');
    const isAbs = /^[a-zA-Z]:[\\/]/.test(trimmed) || trimmed.startsWith('/') || trimmed.startsWith('\\\\');
    if (!isAbs) throw new Error(`outputPath 必须是绝对路径：${trimmed}`);
    const normTarget = normPathForPrefixCheck(trimmed);
    for (const root of readonlyRoots) {
        const normRoot = normPathForPrefixCheck(root);
        if (normRoot && (normTarget === normRoot || normTarget.startsWith(`${normRoot}\\`))) {
            throw new Error(`forbidden_readonly_path: 严禁写入只读源目录（${root}）`);
        }
    }
    return trimmed;
}

/**
 * 纯函数：将 MCP 传入的预设/显式参数与可选角色特征提示词合成为合法 UpscaleOptions。
 */
export function resolveMcpUpscaleOptions(
    raw: Record<string, unknown>,
    roleTraitHint?: string,
): UpscaleOptions {
    const presetMap: Record<string, (typeof UPSCALE_PRESETS)[number]> = {
        natural_repair: UPSCALE_PRESETS[0],
        detail_enhance: UPSCALE_PRESETS[1],
        creative_reshape: UPSCALE_PRESETS[2],
    };
    const presetKey = typeof raw.preset === 'string' ? raw.preset : '';
    const preset = presetMap[presetKey];

    const engine: UpscaleOptions['engine'] = raw.engine === 'faithful' ? 'faithful' : 'creative';
    const model: UpscaleOptions['model'] = raw.model === 'klein4b' ? 'klein4b' : 'klein9b';
    const upscaler: UpscaleOptions['upscaler'] = raw.upscaler === 'anime' ? 'anime' : 'general';
    const scale: UpscaleOptions['scale'] = typeof raw.scale === 'string' && (UPSCALE_SIZES as readonly string[]).includes(raw.scale)
        ? (raw.scale as UpscaleOptions['scale'])
        : '8MP';
    const style: UpscaleOptions['style'] = typeof raw.style === 'string' && raw.style in UPSCALE_STYLES
        ? (raw.style as UpscaleOptions['style'])
        : 'realistic';
    const optimization: UpscaleOptions['optimization'] = typeof raw.optimization === 'string' && raw.optimization in UPSCALE_MODES
        ? (raw.optimization as UpscaleOptions['optimization'])
        : 'denoise';

    const baseCreativity = preset ? preset.creativity : UPSCALE_DEFAULTS.creativity;
    const baseSimilarity = preset ? preset.similarity : UPSCALE_DEFAULTS.similarity;
    const baseStructure = preset ? preset.structure : UPSCALE_DEFAULTS.structure;

    const rawPrompt = typeof raw.prompt === 'string' ? raw.prompt.trim() : '';
    const hint = (roleTraitHint || '').trim();
    const prompt = rawPrompt
        ? rawPrompt.slice(0, 2000)
        : (engine === 'creative' && hint
            ? `Ultra-photorealistic skin pores, natural hair strands, authentic fabric weave and crisp eyes, preserve exact identity. ${hint}`.slice(0, 2000)
            : '');

    const rawTile = typeof raw.tile === 'number' ? raw.tile : UPSCALE_DEFAULTS.tile;
    const tile: UpscaleOptions['tile'] = rawTile === 768 || rawTile === 1024 ? rawTile : 512;

    const seed = typeof raw.seed === 'number' && Number.isSafeInteger(raw.seed) && raw.seed >= 0 && raw.seed <= 4294967295
        ? raw.seed
        : UPSCALE_DEFAULTS.seed;
    const seedLocked = typeof raw.seedLocked === 'boolean' ? raw.seedLocked : Boolean(typeof raw.seed === 'number');

    return {
        version: 2,
        engine,
        model,
        upscaler,
        scale,
        style,
        optimization,
        strength: clampUnit(raw.strength, UPSCALE_DEFAULTS.strength),
        detail: clampUnit(raw.detail, UPSCALE_DEFAULTS.detail),
        creativity: clampInt(raw.creativity, -10, 10, baseCreativity),
        similarity: clampInt(raw.similarity, -10, 10, baseSimilarity),
        structure: clampInt(raw.structure, 0, 3, baseStructure),
        fractal: clampInt(raw.fractal, -5, 5, UPSCALE_DEFAULTS.fractal),
        detailRepair: clampInt(raw.detailRepair, 0, 3, UPSCALE_DEFAULTS.detailRepair),
        tile,
        prompt,
        seed,
        seedLocked,
    };
}

function base64ToUint8Array(base64: string): Uint8Array {
    const bin = atob(base64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
    return out;
}

/**
 * 通过 Atelier 本机 GPU 引擎执行 MCP「图像放大与细节修复」。
 * 支持 status 状态查询与 run 执行（支持 inputPath / assetId / nodeId 三种输入，可选安全写出 outputPath）。
 */
export async function runLocalImageUpscaleViaBridge(
    payload: Record<string, unknown>,
    deps: {
        readCanvasImage?: (nodeId: string) => Promise<{ data: string; mimeType: string }>;
        setHistory?: Dispatch<SetStateAction<HistoryItem[]>>;
        check?: () => void;
    },
): Promise<Record<string, unknown>> {
    const mode = payload.mode === 'status' ? 'status' : 'run';
    if (mode === 'status') {
        const status = await localModelCommand<LocalModelStatus>('local_models_status', { providerId: UPSCALE_CONFIG.id });
        const problem = upscaleUnavailable(status);
        return {
            ok: !problem,
            unavailableReason: problem || null,
            backend: status.hardware.backend,
            creativeSupported: status.imageUpscaleCreativeSupported !== false,
            availableSizes: UPSCALE_SIZES,
            availableStyles: UPSCALE_STYLES,
            availableModes: UPSCALE_MODES,
            presets: {
                natural_repair: { label: '自然修复', creativity: -4, similarity: 7, structure: 3 },
                detail_enhance: { label: '细节增强', creativity: 0, similarity: 4, structure: 2 },
                creative_reshape: { label: '创意重塑', creativity: 4, similarity: 0, structure: 0 },
            },
            recommendedForRealisticRole: {
                preset: 'detail_enhance',
                engine: 'creative',
                model: 'klein9b',
                upscaler: 'general',
                scale: '8MP',
                style: 'realistic',
                optimization: 'denoise',
            },
        };
    }

    deps.check?.();
    if (isStorageTransactionActive()) throw new Error('存储位置正在变更，请稍后再放大');

    const started = Date.now();
    const roleTraitHint = typeof payload.roleTraitHint === 'string' ? payload.roleTraitHint : undefined;
    const rawOptions = payload.options && typeof payload.options === 'object'
        ? (payload.options as Record<string, unknown>)
        : payload;
    let options = resolveMcpUpscaleOptions(rawOptions, roleTraitHint);
    if (!options.seedLocked) {
        options = { ...options, seed: crypto.getRandomValues(new Uint32Array(1))[0] };
    }

    // 1. 加载原图 File
    let file: File | null = null;
    let sourceName = '角色资产';
    const inputPath = typeof payload.inputPath === 'string' ? payload.inputPath.trim() : '';
    const assetId = typeof payload.assetId === 'string' ? payload.assetId.trim() : '';
    const nodeId = typeof payload.nodeId === 'string' ? payload.nodeId.trim() : '';

    if (inputPath) {
        const fs = await import('@tauri-apps/plugin-fs');
        if (!(await fs.exists(inputPath))) throw new Error(`找不到待放大原图：${inputPath}`);
        const bytes = await fs.readFile(inputPath);
        sourceName = inputPath.split(/[\\/]/).pop() || sourceName;
        file = new File([bytes], sourceName, { type: inferImageMime(inputPath) });
    } else if (assetId) {
        const url = await assetStore.getAssetUrl(assetId);
        if (!url) throw new Error(`找不到本地资产：${assetId}`);
        const blob = await (await fetch(url)).blob();
        sourceName = assetId;
        file = new File([blob], `${assetId}.png`, { type: blob.type || 'image/png' });
    } else if (nodeId && deps.readCanvasImage) {
        const img = await deps.readCanvasImage(nodeId);
        const bytes = new Uint8Array(base64ToUint8Array(img.data));
        sourceName = `node_${nodeId}`;
        file = new File([bytes], `${sourceName}.png`, { type: img.mimeType || 'image/png' });
    } else {
        throw new Error('缺少输入原图：请传 inputPath、assetId 或 nodeId');
    }

    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || !file.size || file.size > 36 * 1024 ** 2) {
        throw new Error('原图需为 36 MiB 以内的 PNG、JPEG 或 WebP 图片');
    }

    const size = await washImageSize(file);
    const target = upscaleTarget(size.width, size.height, options.scale);

    // 2. 检测并准备本地 GPU 放大组件
    let status = await localModelCommand<LocalModelStatus>('local_models_status', { providerId: UPSCALE_CONFIG.id });
    const problem = upscaleUnavailable(status);
    if (problem) throw new Error(problem);

    const effectiveOptions: UpscaleOptions = status.imageUpscaleCreativeSupported === false && options.engine === 'creative'
        ? {
            ...options,
            engine: 'faithful',
            optimization: ['repair', 'smart'].includes(options.optimization) ? 'balanced' : options.optimization,
        }
        : options;

    await localModelCommand('image_upscale_install', { options: effectiveOptions });
    status = await localModelCommand<LocalModelStatus>('local_models_status', { providerId: UPSCALE_CONFIG.id });
    const postProblem = upscaleUnavailable(status);
    if (postProblem) throw new Error(postProblem);

    // 3. 校验可选 outputPath
    const rawOutputPath = typeof payload.outputPath === 'string' ? payload.outputPath.trim() : '';
    const safeOutputPath = rawOutputPath ? assertSafeUpscaleOutputPath(rawOutputPath) : '';

    // 4. 执行 GPU 超分
    const taskId = crypto.randomUUID();
    const outputBlob = await runUpscale(file, effectiveOptions, {
        taskId,
        nodeId: nodeId || assetId || 'image_upscale_mcp',
        isCurrent: () => {
            try { deps.check?.(); return true; } catch { return false; }
        },
        onProgress: () => {},
    });
    const outputSize = await washImageSize(outputBlob);
    if (outputSize.width !== target.width || outputSize.height !== target.height) {
        throw new Error(`放大结果尺寸异常：期望 ${target.width}×${target.height}，实际 ${outputSize.width}×${outputSize.height}`);
    }

    // 5. 写入 Atelier SQLite 历史
    const saved = await storeUpscaleResult(
        outputBlob,
        taskId,
        sourceName,
        outputSize,
        effectiveOptions,
        Date.now() - started,
    );
    await ensureHistorySqliteMigrated();
    await persistHistoryToStorage([saved], { force: true });
    deps.setHistory?.((items) => [saved, ...items.filter((item) => item.id !== saved.id)]);

    // 6. 可选安全写出 PNG 到指定绝对路径
    if (safeOutputPath) {
        const fs = await import('@tauri-apps/plugin-fs');
        const parentDir = safeOutputPath.replace(/[\\/][^\\/]+$/, '');
        if (parentDir && !(await fs.exists(parentDir))) {
            await fs.mkdir(parentDir, { recursive: true });
        }
        const buf = new Uint8Array(await outputBlob.arrayBuffer());
        await fs.writeFile(safeOutputPath, buf);
    }

    return {
        ok: true,
        historyId: saved.id,
        assetId: saved._assetId || null,
        url: saved.originalUrl || saved.url,
        outputPath: safeOutputPath || null,
        width: outputSize.width,
        height: outputSize.height,
        durationMs: Date.now() - started,
        modelName: saved.modelName,
        appliedOptions: effectiveOptions,
    };
}
