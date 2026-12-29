import {
    MJ_IMAGE_PROMPT_MAX,
    MJ_STYLE_REF_MAX,
    MJ_SUBJECT_REF_MAX,
} from '../config/api.constants';

export type MjRefSlotRole = 'image' | 'style' | 'subject';

export type MjResolvedRefSlots = {
    imageUrls: string[];
    srefUrls: string[];
    orefUrl?: string;
};

/** 去掉 query/hash，便于 key 与解析后 URL 对齐 */
export function normalizeMjRefMatchKey(url: string): string {
    const raw = String(url || '').trim();
    if (!raw) return '';
    try {
        if (/^https?:\/\//i.test(raw)) {
            const u = new URL(raw);
            return `${u.origin}${u.pathname}`.replace(/\/+$/, '');
        }
    } catch {
        /* keep */
    }
    return raw.split('?')[0].split('#')[0].replace(/\/+$/, '');
}

export function readMjKeyList(raw: unknown, max: number): string[] {
    if (!Array.isArray(raw)) return [];
    const out: string[] = [];
    const seen = new Set<string>();
    for (const item of raw) {
        const k = String(item || '').trim();
        if (!k || seen.has(k)) continue;
        seen.add(k);
        out.push(k);
        if (out.length >= max) break;
    }
    return out;
}

/**
 * 槽位 key → 参考图 URL。
 * key 优先为 assetId，否则为展示 URL；未命中时返回 undefined。
 */
export function resolveMjSlotUrlFromRefs(
    slotKey: unknown,
    refImages: string[],
    refMetaByRawUrl?: Map<string, { assetId?: string }>,
): string | undefined {
    const key = String(slotKey || '').trim();
    if (!key) return undefined;
    const keyNorm = normalizeMjRefMatchKey(key);
    for (const url of refImages) {
        const u = String(url || '').trim();
        if (!u) continue;
        if (u === key) return u;
        if (keyNorm && normalizeMjRefMatchKey(u) === keyNorm) return u;
        const meta = refMetaByRawUrl?.get(u);
        if (meta?.assetId && String(meta.assetId).trim() === key) return u;
        for (const [metaUrl, metaVal] of refMetaByRawUrl || []) {
            if (String(metaVal?.assetId || '').trim() !== key) continue;
            if (normalizeMjRefMatchKey(metaUrl) === normalizeMjRefMatchKey(u)) return u;
            if (u === metaUrl) return u;
        }
    }
    if (/^(https?:|blob:|data:|asset:|file:)/i.test(key)) return key;
    return undefined;
}

export function resolveMjSlotUrlsFromKeys(
    keys: unknown,
    max: number,
    refImages: string[],
    refMetaByRawUrl?: Map<string, { assetId?: string }>,
): string[] {
    const list = readMjKeyList(keys, max);
    const out: string[] = [];
    const seen = new Set<string>();
    for (const key of list) {
        const url = resolveMjSlotUrlFromRefs(key, refImages, refMetaByRawUrl);
        if (!url || seen.has(url)) continue;
        seen.add(url);
        out.push(url);
        if (out.length >= max) break;
    }
    return out;
}

/**
 * 从 settings + 参考图列表解析第三方 MJ 三类槽位。
 * 新 keys 为空时回退旧 oref/sref 单值与未占用 default 连线（截断到上限）。
 */
export function resolveComflyMjRefSlots(opts: {
    settings?: Record<string, unknown> | null;
    refImages: string[];
    refMetaByRawUrl?: Map<string, { assetId?: string }>;
    /** 旧版 oref 连线 / 本地上传 */
    legacyOref?: string | null;
    /** 旧版 sref 连线 / 本地上传 */
    legacySref?: string | null;
}): MjResolvedRefSlots {
    const st = opts.settings || {};
    const refs = (opts.refImages || []).map((u) => String(u || '').trim()).filter(Boolean);
    const meta = opts.refMetaByRawUrl;

    let imageUrls = resolveMjSlotUrlsFromKeys(st.mjImageKeys, MJ_IMAGE_PROMPT_MAX, refs, meta);
    let srefUrls = resolveMjSlotUrlsFromKeys(st.mjStyleKeys, MJ_STYLE_REF_MAX, refs, meta);
    let orefUrl = resolveMjSlotUrlFromRefs(st.mjSubjectKey, refs, meta);

    const hasNewKeys =
        readMjKeyList(st.mjImageKeys, MJ_IMAGE_PROMPT_MAX).length > 0 ||
        readMjKeyList(st.mjStyleKeys, MJ_STYLE_REF_MAX).length > 0 ||
        !!String(st.mjSubjectKey || '').trim();

    if (!hasNewKeys) {
        const legacyOref =
            String(opts.legacyOref || '').trim() ||
            String(st.mjOrefUrl || '').trim() ||
            String(st.mjOref || '').trim() ||
            '';
        const legacySref =
            String(opts.legacySref || '').trim() ||
            String(st.mjSrefUrl || '').trim() ||
            String(st.mjSref || '').trim() ||
            '';
        if (legacyOref) orefUrl = legacyOref;
        if (legacySref) srefUrls = [legacySref].slice(0, MJ_STYLE_REF_MAX);

        const occupied = new Set([orefUrl, ...srefUrls].filter(Boolean) as string[]);
        imageUrls = refs.filter((u) => u && !occupied.has(u)).slice(0, MJ_IMAGE_PROMPT_MAX);
    } else if (imageUrls.length === 0 && refs.length > 0) {
        // 槽位 key 过期 / 未拖入图片提示词：把未占用参考图回退到垫图
        const occupied = new Set([orefUrl, ...srefUrls].filter(Boolean) as string[]);
        imageUrls = refs.filter((u) => u && !occupied.has(u)).slice(0, MJ_IMAGE_PROMPT_MAX);
    }

    return {
        imageUrls: imageUrls.slice(0, MJ_IMAGE_PROMPT_MAX),
        srefUrls: srefUrls.slice(0, MJ_STYLE_REF_MAX),
        orefUrl: orefUrl || undefined,
    };
}

export function promptHasMjFlag(prompt: string, flag: string): boolean {
    const f = String(flag || '').replace(/^--/, '').toLowerCase();
    if (!f) return false;
    return new RegExp(`(?:^|\\s)--${f}(?:\\s|$)`, 'i').test(prompt);
}

function clampMjInt(v: unknown, fallback: number, min: number, max: number): number {
    if (v == null || v === '') return fallback;
    const n = typeof v === 'number' ? v : Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.round(n)));
}

/** 将已解析槽位拼进 MJ imagine prompt（不含版本 / ar / UI 参数） */
export function appendComflyMjRefFlagsToPrompt(
    promptBase: string,
    slots: MjResolvedRefSlots,
    opts?: { ow?: number; sw?: number; sv?: number; iw?: number; hasBase64Images?: boolean; isV9?: boolean },
): string {
    let mjPrompt = String(promptBase || '').trim();
    if (slots.imageUrls.length > 0) {
        mjPrompt = `${slots.imageUrls.join(' ')} ${mjPrompt}`.trim();
    }
    if (slots.imageUrls.length > 0 || opts?.hasBase64Images) {
        const iw = opts?.iw;
        if (iw != null && Number.isFinite(Number(iw)) && !promptHasMjFlag(mjPrompt, 'iw')) {
            const iwVal = opts?.isV9
                ? Math.min(3, Math.max(0, Number(iw)))
                : Math.min(2, Math.max(0.5, Number(iw)));
            mjPrompt = `${mjPrompt} --iw ${iwVal}`.trim();
        }
    }
    if (slots.orefUrl && !promptHasMjFlag(mjPrompt, 'oref')) {
        mjPrompt = `${mjPrompt} --oref ${slots.orefUrl}`.trim();
        const ow = opts?.ow;
        if (ow && ow > 0 && !promptHasMjFlag(mjPrompt, 'ow')) {
            mjPrompt = `${mjPrompt} --ow ${Math.min(1000, Math.max(1, ow))}`.trim();
        }
    }
    if (slots.srefUrls.length > 0 && !promptHasMjFlag(mjPrompt, 'sref')) {
        mjPrompt = `${mjPrompt} --sref ${slots.srefUrls.join(' ')}`.trim();
        const sw = opts?.sw;
        if (sw != null && Number.isFinite(sw) && !promptHasMjFlag(mjPrompt, 'sw')) {
            mjPrompt = `${mjPrompt} --sw ${Math.min(1000, Math.max(0, Math.round(sw)))}`.trim();
        }
        const sv = opts?.isV9 ? undefined : opts?.sv;
        if (sv != null && Number.isFinite(sv) && !promptHasMjFlag(mjPrompt, 'sv')) {
            mjPrompt = `${mjPrompt} --sv ${Math.min(6, Math.max(1, Math.round(sv)))}`.trim();
        }
    }
    return mjPrompt;
}

/**
 * 第三方 MJ 高级设置控件 → prompt 后缀（跳过已存在同名 flag）。
 * 未改动的默认值不写入，避免无意义刷参。
 */
export function appendComflyMjUiParamsToPrompt(
    promptBase: string,
    settings?: Record<string, unknown> | null,
    isV9 = false,
): string {
    const st = settings || {};
    let mjPrompt = String(promptBase || '').trim();
    const push = (seg: string, flag: string) => {
        if (promptHasMjFlag(mjPrompt, flag)) return;
        mjPrompt = `${mjPrompt} ${seg}`.trim();
    };

    if (st.mjStylize != null && st.mjStylize !== '') {
        const stylize = clampMjInt(st.mjStylize, 100, 0, 1000);
        if (stylize !== 100) push(`--stylize ${stylize}`, 'stylize');
    }
    if (st.mjChaos != null && st.mjChaos !== '') {
        const chaos = clampMjInt(st.mjChaos, 0, 0, 100);
        if (chaos > 0) push(`--chaos ${chaos}`, 'chaos');
    }
    if (st.mjWeird != null && st.mjWeird !== '') {
        const weird = clampMjInt(st.mjWeird, 0, 0, 3000);
        if (weird > 0) push(`--weird ${weird}`, 'weird');
    }
    if (isV9) {
        if (st.mjV9Raw ?? st.mjRaw) push('--raw', 'raw');
        if ((st.mjV9Hd ?? st.mjHd) && !promptHasMjFlag(mjPrompt, 'sd')) push('--hd', 'hd');
        if (st.mjThinking) push('--thinking', 'thinking');
        if (st.mjTile === 'both') push('--tile', 'tile');
        if (st.mjTile === 'x' || st.mjTile === 'y') push(`--tile ${st.mjTile}`, 'tile');
        return mjPrompt;
    }
    if (st.mjRaw) {
        // 官方写法 --style raw；若已有 --style 则跳过
        if (!promptHasMjFlag(mjPrompt, 'style') && !promptHasMjFlag(mjPrompt, 'raw')) {
            mjPrompt = `${mjPrompt} --style raw`.trim();
        }
    }
    if (st.mjHd) {
        push('--hd', 'hd');
    }
    const quality = String(st.mjQuality ?? '').trim();
    if (quality && quality !== '1' && ['0.25', '0.5', '1', '2'].includes(quality)) {
        if (!promptHasMjFlag(mjPrompt, 'q') && !promptHasMjFlag(mjPrompt, 'quality')) {
            mjPrompt = `${mjPrompt} --q ${quality}`.trim();
        }
    }

    return mjPrompt;
}

/** 面板展示用：读取控件当前值（含默认） */
export function readComflyMjUiParams(settings?: Record<string, unknown> | null): {
    stylize: number;
    chaos: number;
    weird: number;
    raw: boolean;
    hd: boolean;
    sw: number;
    sv: number;
    iw: number;
    ow: number;
    quality: string;
} {
    const st = settings || {};
    return {
        stylize: clampMjInt(st.mjStylize, 100, 0, 1000),
        chaos: clampMjInt(st.mjChaos, 0, 0, 100),
        weird: clampMjInt(st.mjWeird, 0, 0, 3000),
        raw: Boolean(st.mjRaw),
        hd: Boolean(st.mjHd),
        sw: clampMjInt(st.mjSw, 100, 0, 1000),
        sv: clampMjInt(st.mjSv, 4, 1, 6),
        iw: (() => {
            if (st.mjIw == null || st.mjIw === '') return 1;
            const n = Number(st.mjIw);
            if (!Number.isFinite(n)) return 1;
            const allowed = [0.5, 1, 1.5, 2];
            return allowed.reduce((best, cur) =>
                Math.abs(cur - n) < Math.abs(best - n) ? cur : best,
            );
        })(),
        ow: clampMjInt(st.mjOw, 100, 0, 1000),
        quality: ['0.25', '0.5', '1', '2'].includes(String(st.mjQuality ?? ''))
            ? String(st.mjQuality)
            : '1',
    };
}

/** V8 系列和 V9 支持 --hd */
export function isComflyMjHdVersion(mjVersion?: string | null): boolean {
    const v = String(mjVersion || '').toLowerCase();
    return v.trim() === '--v 9' || /--v\s*8(\.|$)/.test(v) || v.includes('8.1') || v.includes('8.2') || v.includes('--v 8');
}
