/** 方舟 / sdols 的 /v1/files 回执解析。不写节点、不走 generate()。 */
export function extractUploadedFilePublicUrl(
    json: unknown,
    rawText: string,
    uploadEndpoint: string,
    apiRoot: string,
): string | null {
    const t = String(rawText || '').trim();
    if (/^https?:\/\//i.test(t) && t.length < 4096) return t;

    const httpsStrings: string[] = [];
    const walk = (v: unknown, depth: number) => {
        if (depth > 10 || v == null) return;
        if (typeof v === 'string') {
            if (/^https?:\/\//i.test(v) && v.length < 4096) httpsStrings.push(v);
            return;
        }
        if (Array.isArray(v)) {
            v.forEach((x) => walk(x, depth + 1));
            return;
        }
        if (typeof v === 'object') {
            Object.values(v as Record<string, unknown>).forEach((x) => walk(x, depth + 1));
        }
    };
    walk(json, 0);
    if (httpsStrings.length > 0) return httpsStrings[0];

    const j = json as Record<string, unknown> | null;
    const data = (j?.data && typeof j.data === 'object' ? j.data : null) as Record<string, unknown> | null;
    const pick = (...vals: unknown[]) => vals.find((x) => typeof x === 'string' && String(x).trim()) as string | undefined;
    const nested =
        pick(
            j?.url,
            j?.file_url,
            j?.download_url,
            j?.uri,
            j?.fileUrl,
            data?.url,
            data?.file_url,
            data?.download_url,
            data?.uri,
            (data?.file as Record<string, unknown> | undefined)?.url,
            (j?.result as Record<string, unknown> | undefined)?.url,
        ) || '';
    if (nested && /^https?:\/\//i.test(nested)) return nested.trim();

    const relPath = pick(data?.path, j?.path, data?.file_path, j?.file_path);
    if (relPath && relPath.startsWith('/') && !relPath.startsWith('//')) {
        return `${apiRoot.replace(/\/+$/, '')}${relPath}`;
    }

    const fileId =
        (j?.id as string | undefined) ||
        (data?.id as string | undefined) ||
        (data?.file_id as string | undefined) ||
        (j?.file_id as string | undefined) ||
        (data?.upload_file_id as string | undefined);
    if (fileId && typeof fileId === 'string' && fileId.length > 0 && !fileId.startsWith('http')) {
        const ep = uploadEndpoint.replace(/\/+$/, '');
        const stripFiles = ep
            .replace(/\/v1\/files$/i, '')
            .replace(/\/seedance\/v1\/files$/i, '')
            .replace(/\/seedance\/v3\/files$/i, '');
        const roots = Array.from(new Set([stripFiles, apiRoot.replace(/\/+$/, '')])).filter(Boolean);
        for (const root of roots) {
            const contentUrl = `${root}/v1/files/${encodeURIComponent(fileId)}/content`;
            console.log('[Seedance 2.0] upload 响应无直链，尝试 content URL:', contentUrl.slice(0, 120));
            return contentUrl;
        }
    }
    return null;
}

/** comfly 常见无 /api/v3/files，放末位；可在 localStorage 设 qiaodoumayi_sdols_upload_url 覆盖首项 */
export function listSeedanceArkUploadCandidates(params: {
    preferComflyFirst: boolean;
    apiRoot: string;
    klingUploadBase: string;
    customSdolsUpload?: string;
}): string[] {
    const apiRoot = String(params.apiRoot || '').replace(/\/+$/, '');
    const klingUploadBase = String(params.klingUploadBase || '').replace(/\/+$/, '');
    const custom = String(params.customSdolsUpload || '').trim().replace(/\/+$/, '');
    if (params.preferComflyFirst) {
        return [
            ...(custom ? [custom] : []),
            `${apiRoot}/v1/files`,
            `${apiRoot}/seedance/v1/files`,
            `${apiRoot}/seedance/v3/files`,
            `${klingUploadBase}/v1/files`,
            `${apiRoot}/zhonglian/api/v1/proxy/ark/files`,
            `${apiRoot}/api/v3/files`,
        ];
    }
    return [
        `${klingUploadBase}/v1/files`,
        `${apiRoot}/zhonglian/api/v1/proxy/ark/files`,
        `${apiRoot}/v1/files`,
        `${apiRoot}/api/v3/files`,
    ];
}

/**
 * 与 nodes_doubao.py Comfly_Doubao_Seedance2_0.upload_file_bytes 一致：
 * 上传到「当前生成 base」同源地址时用当前任务的 apiKey，禁止误用 kling-o1 专用 key。
 */
export function resolveSeedanceArkUploadBearer(params: {
    uploadUrl: string;
    baseUrl: string;
    taskAuthKey: string;
    klingUploadKey: string;
}): string {
    try {
        const u = new URL(params.uploadUrl);
        const baseNorm = /^https?:\/\//i.test(params.baseUrl) ? params.baseUrl : `https://${params.baseUrl}`;
        const genOrigin = new URL(baseNorm).origin;
        if (u.origin === genOrigin) return params.taskAuthKey || params.klingUploadKey;
    } catch {
        /* ignore */
    }
    return params.klingUploadKey;
}
