import { sharedEndpointId } from '../../config/endpointConnections';
import { soonAccountApiOrigin } from '../../utils/platformApi';
import { soonVideoRequestHeaders } from '../../utils/soonVideoApi';
import { appendMjExtraParamsToPrompt, resolveMjImagineSettings } from '../../utils/mjExtraParams';
import {
    appendComflyMjRefFlagsToPrompt,
    appendComflyMjUiParamsToPrompt,
    promptHasMjFlag,
    resolveComflyMjRefSlots,
    resolveMjSlotUrlsFromKeys,
} from '../../utils/mjRefSlots';
import {
    SOON_MJ_V9_API_MODEL,
    SOON_MJ_V9_BLEND_MAX_IMAGES,
    SOON_MJ_V9_BLEND_MIN_IMAGES,
    SOON_MJ_V9_GENERATE_MAX_IMAGES,
    isSoonMjV9SubmitEndpoint,
    promptHasSoonMjV9HdFlag,
    resolveSoonMjV9Action,
    resolveSoonMjV9AspectRatio,
    resolveSoonMjV9Quality,
    sanitizeSoonMjV9PromptText,
    soonMjV9PollUrl,
    soonMjV9RequestHeaders,
    soonMjV9SubmitUrl,
    validateSoonMjV9PromptLength,
} from '../../utils/midjourneyV9Soon';

/** MJ prompt 可直接使用的 Discord CDN 图链。 */
export function isMjDiscordPromptImageUrl(url: string): boolean {
    const u = String(url || '').trim().toLowerCase();
    if (!/^https?:\/\//i.test(u)) return false;
    return (
        u.includes('cdn.discordapp.com') ||
        u.includes('media.discordapp.net') ||
        /discord(app)?\.com\/attachments\//i.test(u)
    );
}

/** 非 Discord 图片先读取为 base64，按中转和参考图用途决定发送方式。 */
export function needsMjBase64ImageUpload(url: string): boolean {
    const u = String(url || '').trim();
    if (!u) return false;
    return !isMjDiscordPromptImageUrl(u);
}

export type MidjourneyImagineRequestInput = {
    settings?: Record<string, unknown>;
    refImages: string[];
    /** 旧版图片服务允许直接传入已分类的远程 URL。 */
    legacyServiceRefs?: { imagePrompts?: string[]; srefs?: string[] };
    refMetaByRawUrl?: Map<string, { assetId?: string }>;
    legacyOref: string | null;
    legacySref: string | null;
    prompt: string;
    ratio: string;
    baseUrl: string;
    apiKey: string;
};

export type MidjourneyImagineRequestAssets = {
    toUploadBase64: (imgUrl: string) => Promise<string>;
    /** Soon Midjourney-v9 使用公网 HTTPS 图链（OSS/图床），不走 /mj/submit/upload 或 base64Array。 */
    toPublicHttpsUrl?: (imgUrl: string) => Promise<string>;
    onUploadProgress?: () => void;
    fetchUpload?: (url: string, init: RequestInit) => Promise<Response>;
};

export type MidjourneyImagineRequestOk = {
    endpoint: string;
    payload: Record<string, unknown>;
    useMultipart: false;
    headers?: Record<string, string>;
    /** true 表示走 Soon Midjourney-v9（POST /v1/images/generations + GET /v1/images/tasks/{id}） */
    isSoonV9?: boolean;
};

export type MidjourneyImagineRequestResult = MidjourneyImagineRequestOk | { error: string };

/** 上传、绘图和任务查询必须使用同一速度和渠道分组。 */
export function mjImagineRoute(baseUrl: string, mode: string, apiKey: string, platformGroup?: unknown) {
    if (sharedEndpointId(baseUrl) !== 'soonstudio') return { root: `${baseUrl}/${mode}/mj` };
    const prefix = mode === 'relax' || mode === 'turbo' ? `/mj-${mode}` : '';
    return {
        root: `${soonAccountApiOrigin(baseUrl)}${prefix}/mj`,
        headers: soonVideoRequestHeaders('Midjourney', apiKey, platformGroup),
    };
}

/** 使用已提交的根路径，节点切换版本或速度后也不会串任务。 */
export function mjImaginePollUrl(submitUrl: string, taskId: string): string {
    if (isSoonMjV9SubmitEndpoint(submitUrl)) {
        return soonMjV9PollUrl(taskId, submitUrl);
    }
    return submitUrl.replace(/\/submit\/imagine$/, '') + '/task/' + encodeURIComponent(taskId) + '/fetch';
}

async function resolveSoonV9PublicHttpsUrls(
    urls: string[],
    assets: MidjourneyImagineRequestAssets,
): Promise<{ urls: string[] } | { error: string }> {
    if (!urls.length) return { urls: [] };
    const hasLocal = urls.some((u) => !/^https:\/\//i.test(u));
    if (hasLocal) assets.onUploadProgress?.();
    const out: string[] = [];
    for (const raw of urls) {
        const trimmed = String(raw || '').trim();
        if (!trimmed) continue;
        let resolved = trimmed;
        if (!/^https:\/\//i.test(resolved)) {
            if (!assets.toPublicHttpsUrl) {
                return { error: 'Soon Midjourney V9 参考图需要公网 HTTPS 地址（本地图片请先在「设置 → 画布功能 → 图床」开启图床上传）' };
            }
            try {
                resolved = String(await assets.toPublicHttpsUrl(trimmed) || '').trim();
            } catch (error) {
                return { error: `参考图上传失败: ${(error as Error).message}` };
            }
        }
        if (!/^https:\/\//i.test(resolved)) {
            return { error: 'Soon Midjourney V9 参考图需要公网 HTTPS 地址（本地图片请先在「设置 → 画布功能 → 图床」开启图床上传）' };
        }
        out.push(resolved);
    }
    return { urls: out };
}

async function buildSoonMidjourneyV9Request(
    input: MidjourneyImagineRequestInput,
    assets: MidjourneyImagineRequestAssets,
    resolved: { prompt: string; extra: string },
): Promise<MidjourneyImagineRequestResult> {
    const settings = input.settings || {};
    const action = resolveSoonMjV9Action(settings);
    const headers = soonMjV9RequestHeaders(input.apiKey, settings.platformGroup);
    const endpoint = soonMjV9SubmitUrl(input.baseUrl);
    const slots = resolveComflyMjRefSlots(input);
    const legacyRefs = input.legacyServiceRefs;
    if (legacyRefs) {
        if (legacyRefs.imagePrompts?.length) slots.imageUrls = legacyRefs.imagePrompts;
        if (legacyRefs.srefs?.length) slots.srefUrls = legacyRefs.srefs;
    }

    if (action === 'blend') {
        const refs = (input.refImages || []).map((u) => String(u || '').trim()).filter(Boolean);
        let blendSources = legacyRefs?.imagePrompts?.length
            ? [...legacyRefs.imagePrompts]
            : resolveMjSlotUrlsFromKeys(settings.mjImageKeys, SOON_MJ_V9_BLEND_MAX_IMAGES, refs, input.refMetaByRawUrl);
        if (blendSources.length === 0) {
            const occupied = new Set(slots.srefUrls);
            const fallback = refs.filter((u) => !occupied.has(u));
            blendSources = fallback.length ? fallback : slots.imageUrls;
        }
        if (blendSources.length < SOON_MJ_V9_BLEND_MIN_IMAGES) {
            return { error: `Soon Midjourney V9 融图模式需要 ${SOON_MJ_V9_BLEND_MIN_IMAGES} 到 ${SOON_MJ_V9_BLEND_MAX_IMAGES} 张参考图` };
        }
        if (blendSources.length > SOON_MJ_V9_BLEND_MAX_IMAGES) {
            return { error: `Soon Midjourney V9 融图模式最多支持 ${SOON_MJ_V9_BLEND_MAX_IMAGES} 张参考图` };
        }
        const uploaded = await resolveSoonV9PublicHttpsUrls(blendSources, assets);
        if ('error' in uploaded) return uploaded;
        const { aspectRatio } = resolveSoonMjV9AspectRatio(input.ratio, 'blend');
        return {
            endpoint,
            headers,
            payload: {
                model: SOON_MJ_V9_API_MODEL,
                action: 'blend',
                images: uploaded.urls,
                aspect_ratio: aspectRatio,
            },
            useMultipart: false,
            isSoonV9: true,
        };
    }

    const promptHadHd =
        promptHasSoonMjV9HdFlag(input.prompt) || promptHasSoonMjV9HdFlag(String(settings.mjExtraParams || ''));
    const quality = resolveSoonMjV9Quality(settings, { promptHadHd });
    const cleanPrompt = sanitizeSoonMjV9PromptText(resolved.prompt);
    const cleanExtra = sanitizeSoonMjV9PromptText(resolved.extra);

    if (quality === '4K') {
        if (promptHasMjFlag(cleanPrompt, 'thinking') || promptHasMjFlag(cleanExtra, 'thinking')) {
            return { error: 'Soon Midjourney V9 的 4K 模式不支持 --thinking 参数，请切换为 1K / 2K 或移除 --thinking' };
        }
        const hasAnyRef =
            slots.imageUrls.length > 0 ||
            slots.srefUrls.length > 0 ||
            promptHasMjFlag(cleanPrompt, 'sref') ||
            promptHasMjFlag(cleanExtra, 'sref');
        if (hasAnyRef) {
            return { error: 'Soon Midjourney V9 的 4K 模式不支持参考图，请切换为 1K / 2K 或移除参考图' };
        }
    }

    if (slots.imageUrls.length > SOON_MJ_V9_GENERATE_MAX_IMAGES) {
        return { error: 'Soon Midjourney V9 常规生图最多支持 1 张垫图；多图融合请在高级设置中切换为「融图」模式（支持 2–5 张）' };
    }

    const srefSources =
        promptHasMjFlag(cleanPrompt, 'sref') || promptHasMjFlag(cleanExtra, 'sref') ? [] : [...slots.srefUrls];
    const resolvedPromptImages = await resolveSoonV9PublicHttpsUrls(slots.imageUrls, assets);
    if ('error' in resolvedPromptImages) return resolvedPromptImages;
    const resolvedSrefs = await resolveSoonV9PublicHttpsUrls(srefSources, assets);
    if ('error' in resolvedSrefs) return resolvedSrefs;

    const promptHasAr =
        promptHasMjFlag(cleanPrompt, 'ar') ||
        promptHasMjFlag(cleanPrompt, 'aspect') ||
        promptHasMjFlag(cleanExtra, 'ar') ||
        promptHasMjFlag(cleanExtra, 'aspect');
    const { aspectRatio, extraArFlag } = resolveSoonMjV9AspectRatio(input.ratio, 'generate', promptHasAr);

    let mjPrompt = cleanPrompt;
    if (extraArFlag) mjPrompt = `${mjPrompt} ${extraArFlag}`.trim();
    mjPrompt = appendComflyMjRefFlagsToPrompt(
        mjPrompt,
        { imageUrls: [], srefUrls: resolvedSrefs.urls },
        {
            sw: settings.mjSw as number | undefined,
            iw: (settings.mjV9Iw ?? settings.mjIw) as number | undefined,
            isV9: true,
            hasBase64Images: resolvedPromptImages.urls.length > 0,
        },
    );
    mjPrompt = appendComflyMjUiParamsToPrompt(
        mjPrompt,
        {
            ...settings,
            mjV9Hd: false,
            mjHd: false,
            ...(quality === '4K' ? { mjThinking: false } : {}),
        },
        true,
    );
    mjPrompt = appendMjExtraParamsToPrompt(mjPrompt, cleanExtra);
    const lengthError = validateSoonMjV9PromptLength(mjPrompt);
    if (lengthError) return { error: lengthError };

    console.log('[MJ V9 Soon] 请求发参', {
        quality,
        aspectRatio,
        imageCount: resolvedPromptImages.urls.length,
        srefCount: resolvedSrefs.urls.length,
        promptPreview: mjPrompt.slice(0, 240),
    });

    return {
        endpoint,
        headers,
        payload: {
            model: SOON_MJ_V9_API_MODEL,
            prompt: mjPrompt.trim(),
            ...(resolvedPromptImages.urls.length ? { images: resolvedPromptImages.urls } : {}),
            aspect_ratio: aspectRatio,
            quality,
        },
        useMultipart: false,
        isSoonV9: true,
    };
}

export async function buildMidjourneyImagineRequest(
    input: MidjourneyImagineRequestInput,
    assets: MidjourneyImagineRequestAssets,
): Promise<MidjourneyImagineRequestResult> {
    const settings = input.settings || {};
    const gateway = sharedEndpointId(input.baseUrl);
    const soon = gateway === 'soonstudio';
    const comfly = gateway === 'comfly' || gateway === 't8star';
    const { prompt, extra, version, mode, isV9 } = resolveMjImagineSettings(settings, input.prompt, soon);
    if (soon && isV9) {
        return buildSoonMidjourneyV9Request(input, assets, { prompt, extra });
    }
    const route = mjImagineRoute(input.baseUrl, mode, input.apiKey, settings.platformGroup);
    const slots = resolveComflyMjRefSlots(input);
    const legacyRefs = input.legacyServiceRefs;
    if (legacyRefs) {
        if (legacyRefs.imagePrompts?.length) slots.imageUrls = legacyRefs.imagePrompts;
        if (legacyRefs.srefs?.length) slots.srefUrls = legacyRefs.srefs;
        if (!slots.orefUrl && input.legacyOref) slots.orefUrl = input.legacyOref;
    }
    const needsUpload = (url: string) => soon || (legacyRefs ? !/^https?:/i.test(url) : needsMjBase64ImageUpload(url));

    // 先分配槽位，再忽略主体，避免把旧版主体图当成未分类的垫图上传。
    const subject = isV9 || ((soon || comfly) && promptHasMjFlag(prompt, 'oref')) ? undefined : slots.orefUrl;
    const base64Array: string[] = [];

    const imagePromptUrls: (string | null)[] = [];
    const imageBodies: string[] = [];
    const srefUrls: (string | null)[] = (soon || comfly) && promptHasMjFlag(prompt, 'sref') ? [] : [...slots.srefUrls];
    let orefImageUrl = subject || '';

    const imagesToUpload: string[] = [];
    const imageIndexMap = new Map<string, number>();

    const queueUpload = (localUrl: string, mapKey: string) => {
        imagesToUpload.push(localUrl);
        imageIndexMap.set(mapKey, imagesToUpload.length - 1);
        return '';
    };

    // Comfly 的独立上传依赖中转方 OSS，普通垫图可随 imagine 直接提交。
    for (const url of slots.imageUrls) {
        if (!needsUpload(url)) {
            imagePromptUrls.push(url);
        } else if (soon || comfly) {
            imageBodies.push(url);
        } else {
            queueUpload(url, `image_${imagePromptUrls.length}`);
            imagePromptUrls.push(null);
        }
    }
    for (let i = 0; i < srefUrls.length; i++) {
        const u = srefUrls[i];
        if (u && needsUpload(u)) {
            srefUrls[i] = null;
            queueUpload(u, `sref_${i}`);
        }
    }
    if (orefImageUrl && needsUpload(orefImageUrl)) {
        orefImageUrl = queueUpload(orefImageUrl, 'oref');
    }

    if (imageBodies.length) {
        if (soon && imageBodies.length > 5) return { error: 'Soon MJ 最多支持 5 张垫图' };
        try {
            base64Array.push(...await Promise.all(imageBodies.map(url => assets.toUploadBase64(url))));
        } catch (error) {
            return { error: `垫图读取失败: ${(error as Error).message}` };
        }
        // 6 MiB 原图编码后为 8 MiB，不计 data URL 头。
        const maxBase64Length = 6 * 1024 * 1024 * 4 / 3;
        if (soon && base64Array.some(data => data.length - data.indexOf(',') - 1 > maxBase64Length)) {
            return { error: 'Soon MJ 每张垫图不能超过 6 MB，请压缩后重试' };
        }
    }

    if (imagesToUpload.length > 0) {
        try {
            assets.onUploadProgress?.();
            const uploadEndpoint = soon ? `${route.root}/submit/upload` : `${input.baseUrl}/mj/submit/upload-discord-images`;
            const processedImages = await Promise.all(
                imagesToUpload.map((imgUrl) => assets.toUploadBase64(imgUrl)),
            );
            const uploadResp = await (assets.fetchUpload || fetch)(uploadEndpoint, {
                method: 'POST',
                headers: { Authorization: `Bearer ${input.apiKey}`, 'Content-Type': 'application/json', ...route.headers },
                body: JSON.stringify({ base64Array: processedImages }),
            });
            if (!uploadResp.ok) {
                const errorText = await uploadResp.text();
                throw new Error(`图片上传失败: ${uploadResp.status} - ${errorText}`);
            }
            const uploadData = await uploadResp.json();
            let uploadedUrls: string[];
            if (comfly && uploadData.description === 'upload_failed_invalid_oss') {
                // 风格和主体必须保留 URL 角色。仅复用画布的公开原图，禁止把签名或本地地址写进提示词。
                const { isOssBareOriginalImageUrl } = await import('../../utils/globalOssMaterial');
                if (!imagesToUpload.every(url => /^https:\/\/[^\s?#@]+$/i.test(url) && isOssBareOriginalImageUrl(url))) {
                    const siteLabel = gateway === 't8star' ? 'T8Star' : 'Comfly';
                    return { error: `${siteLabel} 参考图上传服务不可用（upload_failed_invalid_oss），请使用公开图床原图作为风格或主体参考。` };
                }
                uploadedUrls = imagesToUpload;
            } else if (uploadData.code === 1 && Array.isArray(uploadData.result)) {
                uploadedUrls = uploadData.result;
            } else {
                throw new Error(uploadData.description || '上传返回格式错误');
            }
            if (soon && (uploadedUrls.length !== imagesToUpload.length || uploadedUrls.some(url => !url || typeof url !== 'string'))) {
                return { error: 'Soon MJ 参考图上传未返回完整的图片地址' };
            }
            if (imageIndexMap.has('oref')) orefImageUrl = uploadedUrls[imageIndexMap.get('oref')!] || '';
            for (let i = 0; i < imagePromptUrls.length; i++) {
                if (imagePromptUrls[i] === null && imageIndexMap.has(`image_${i}`)) {
                    imagePromptUrls[i] = uploadedUrls[imageIndexMap.get(`image_${i}`)!] || null;
                }
            }
            for (let i = 0; i < srefUrls.length; i++) {
                if (srefUrls[i] === null && imageIndexMap.has(`sref_${i}`)) {
                    srefUrls[i] = uploadedUrls[imageIndexMap.get(`sref_${i}`)!] || null;
                }
            }
        } catch (uploadError) {
            return { error: `图片上传失败: ${(uploadError as Error).message}` };
        }
    }

    const finalImagePrompts = imagePromptUrls.filter((url): url is string => !!url);
    const finalSrefs = srefUrls.filter((url): url is string => !!url);
    let mjPrompt = version ? `${prompt} ${version}`.trim() : prompt;
    if (input.ratio !== 'Auto' && !mjPrompt.includes('--ar ')) mjPrompt = `${mjPrompt} --ar ${input.ratio}`.trim();
    mjPrompt = appendComflyMjRefFlagsToPrompt(mjPrompt, {
        imageUrls: finalImagePrompts,
        srefUrls: finalSrefs,
        orefUrl: orefImageUrl || undefined,
    }, {
        ow: settings.mjOw as number | undefined,
        sw: settings.mjSw as number | undefined,
        sv: settings.mjSv as number | undefined,
        iw: (isV9 ? settings.mjV9Iw ?? settings.mjIw : settings.mjIw) as number | undefined,
        isV9,
        hasBase64Images: base64Array.length > 0,
    });
    mjPrompt = appendComflyMjUiParamsToPrompt(mjPrompt, settings, isV9);
    mjPrompt = appendMjExtraParamsToPrompt(mjPrompt, extra);
    if (soon) mjPrompt = `${mjPrompt} --${mode}`;

    console.log('[MJ] 槽位发参', {
        imagePromptCount: finalImagePrompts.length + base64Array.length,
        srefCount: finalSrefs.length,
        hasOref: !!orefImageUrl,
        promptPreview: mjPrompt.slice(0, 240),
    });

    return {
        endpoint: `${route.root}/submit/imagine`,
        ...(soon ? { headers: route.headers } : {}),
        payload: { prompt: mjPrompt.trim(), base64Array, ...(soon ? { botType: 'MID_JOURNEY' } : {}) },
        useMultipart: false,
    };
}
