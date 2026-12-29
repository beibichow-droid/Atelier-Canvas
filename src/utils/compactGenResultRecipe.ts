/** 切主图时一并还原的提示词 / 模型参数（不含成片展示态） */
export type CompactGenResultRecipe = {
    prompt?: string;
    settings?: Record<string, unknown>;
};

type RecipeSource = {
    prompt?: unknown;
    settings?: unknown;
};

/** 历史、成片、OSS、控件态：不能写进 recipe，否则切图会覆盖当前展示 */
const COMPACT_GEN_RESULT_RECIPE_OMIT_KEYS = new Set<string>([
    'generationVersions',
    'activeGenerationVersionIndex',
    '_preGenerateSnapshot',
    'compactImageWidget',
    'generatedImages',
    'generatedImageUrl',
    'mjImages',
    'previewMjImages',
    'batchImages',
    '_mjAssetIds',
    '_mjPreviewAssetIds',
    '_contentAssetId',
    '_assetId',
    '_localCacheAssetId',
    '_compactOriginalRelPath',
    '_globalOssUrlOnly',
    '_ossRemoteUrl',
    '_ossThumbnailUrl',
    '_ossUrlOnlyMode',
    '_ossUploading',
    'previewActualSize',
    'previewSize',
    'imageSize',
    'previewSourceModel',
    'selectedPreviewImage',
    'selectedMjImageIndex',
    'videoPosterUrl',
    '_localVideoPlaybackUrl',
    '_canvasDisplayPreviewUrl',
    '_batchOutputInputImageIds',
    'previewOssRemoteUrl',
    'previewMjOssRemoteUrls',
    '_sourceRemoteResultUrl',
    'selectedPreviewId',
    '_autoCreatedPreviewId',
]);

function compactRecipePrompt(value: unknown): string | undefined {
    return typeof value === 'string' ? value : undefined;
}

function pickCompactGenResultRecipeSettings(
    raw: unknown,
): Record<string, unknown> | undefined {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
    const next: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
        if (COMPACT_GEN_RESULT_RECIPE_OMIT_KEYS.has(key)) continue;
        next[key] = value;
    }
    return Object.keys(next).length > 0 ? next : undefined;
}

function buildCompactGenResultRecipe(
    prompt: string | undefined,
    settings: Record<string, unknown> | undefined,
): CompactGenResultRecipe | undefined {
    if (prompt == null && !settings) return undefined;
    return {
        ...(prompt != null ? { prompt } : {}),
        ...(settings ? { settings } : {}),
    };
}

export function normalizeCompactGenResultRecipe(
    raw: unknown,
): CompactGenResultRecipe | undefined {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
    const item = raw as Record<string, unknown>;
    return buildCompactGenResultRecipe(
        compactRecipePrompt(item.prompt),
        pickCompactGenResultRecipeSettings(item.settings),
    );
}

export function captureCompactGenResultRecipe(
    source: RecipeSource,
): CompactGenResultRecipe | undefined {
    return buildCompactGenResultRecipe(
        compactRecipePrompt(source.prompt),
        pickCompactGenResultRecipeSettings(source.settings),
    );
}

export function mergeCompactGenResultRecipe(
    previous: unknown,
    incoming: unknown,
): CompactGenResultRecipe | undefined {
    const prev = normalizeCompactGenResultRecipe(previous);
    const next = normalizeCompactGenResultRecipe(incoming);
    if (!prev) return next;
    if (!next) return prev;
    const settings =
        prev.settings || next.settings
            ? { ...(prev.settings || {}), ...(next.settings || {}) }
            : undefined;
    return buildCompactGenResultRecipe(
        next.prompt != null ? next.prompt : prev.prompt,
        settings,
    );
}

export function applyCompactGenResultRecipeToSettings(
    settings: Record<string, unknown>,
    recipe: unknown,
): Record<string, unknown> {
    const normalized = normalizeCompactGenResultRecipe(recipe);
    if (!normalized?.settings) return settings;
    return {
        ...settings,
        ...normalized.settings,
    };
}
