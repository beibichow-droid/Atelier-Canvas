/**
 * POS（https://pos.piflow.xyz）S3 兼容寻址。
 * Region 固定 auto，必须路径式：https://endpoint/bucket/key。
 * 桶默认私有，浏览器和第三方拉图用 7 天预签名；画布展示时用当前密钥续签。
 */

export const POS_S3_REGION = 'auto';
const PRESIGN_SECONDS = 7 * 24 * 60 * 60;
const REFRESH_MARGIN_MS = 60 * 60 * 1000;

const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(x: number, n: number): number {
    return (x >>> n) | (x << (32 - n));
}

function sha256Bytes(data: Uint8Array): Uint8Array {
    const bitLen = data.length * 8;
    const pad = (64 - ((data.length + 9) % 64)) % 64;
    const buf = new Uint8Array(data.length + 1 + pad + 8);
    buf.set(data);
    buf[data.length] = 0x80;
    const view = new DataView(buf.buffer);
    view.setUint32(buf.length - 4, bitLen >>> 0, false);
    view.setUint32(buf.length - 8, Math.floor(bitLen / 0x100000000), false);
    const w = new Uint32Array(64);
    let a0 = 0x6a09e667, b0 = 0xbb67ae85, c0 = 0x3c6ef372, d0 = 0xa54ff53a;
    let e0 = 0x510e527f, f0 = 0x9b05688c, g0 = 0x1f83d9ab, h0 = 0x5be0cd19;
    for (let off = 0; off < buf.length; off += 64) {
        for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4, false);
        for (let i = 16; i < 64; i++) {
            const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
            const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
            w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
        }
        let a = a0, b = b0, c = c0, d = d0, e = e0, f = f0, g = g0, h = h0;
        for (let i = 0; i < 64; i++) {
            const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
            const ch = (e & f) ^ (~e & g);
            const t1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
            const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
            const maj = (a & b) ^ (a & c) ^ (b & c);
            const t2 = (S0 + maj) >>> 0;
            h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
        }
        a0 = (a0 + a) >>> 0; b0 = (b0 + b) >>> 0; c0 = (c0 + c) >>> 0; d0 = (d0 + d) >>> 0;
        e0 = (e0 + e) >>> 0; f0 = (f0 + f) >>> 0; g0 = (g0 + g) >>> 0; h0 = (h0 + h) >>> 0;
    }
    const out = new Uint8Array(32);
    const ov = new DataView(out.buffer);
    [a0, b0, c0, d0, e0, f0, g0, h0].forEach((n, i) => ov.setUint32(i * 4, n, false));
    return out;
}

function bytesToHex(bytes: Uint8Array): string {
    let out = '';
    for (const b of bytes) out += b.toString(16).padStart(2, '0');
    return out;
}

function concatBytes(a: Uint8Array, b: Uint8Array): Uint8Array {
    const out = new Uint8Array(a.length + b.length);
    out.set(a);
    out.set(b, a.length);
    return out;
}

export function sha256Hex(data: Uint8Array | string): string {
    const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
    return bytesToHex(sha256Bytes(bytes));
}

function hmacSha256(key: Uint8Array, data: Uint8Array): Uint8Array {
    const block = 64;
    let k = key.length > block ? sha256Bytes(key) : key;
    if (k.length < block) {
        const padded = new Uint8Array(block);
        padded.set(k);
        k = padded;
    }
    const ipad = new Uint8Array(block);
    const opad = new Uint8Array(block);
    for (let i = 0; i < block; i++) {
        ipad[i] = k[i] ^ 0x36;
        opad[i] = k[i] ^ 0x5c;
    }
    return sha256Bytes(concatBytes(opad, sha256Bytes(concatBytes(ipad, data))));
}

export function awsSigningKeyHex(secret: string, dateStamp: string, region: string, service: string): string {
    let key = hmacSha256(new TextEncoder().encode(`AWS4${secret}`), new TextEncoder().encode(dateStamp));
    key = hmacSha256(key, new TextEncoder().encode(region));
    key = hmacSha256(key, new TextEncoder().encode(service));
    key = hmacSha256(key, new TextEncoder().encode('aws4_request'));
    return bytesToHex(key);
}

export function awsEncode(value: string): string {
    let out = '';
    for (const b of new TextEncoder().encode(value)) {
        if (
            (b >= 0x41 && b <= 0x5a) ||
            (b >= 0x61 && b <= 0x7a) ||
            (b >= 0x30 && b <= 0x39) ||
            b === 0x2d || b === 0x5f || b === 0x2e || b === 0x7e
        ) {
            out += String.fromCharCode(b);
        } else {
            out += `%${b.toString(16).toUpperCase().padStart(2, '0')}`;
        }
    }
    return out;
}

export function encodePosPath(value: string): string {
    return String(value || '')
        .split('/')
        .filter((seg, index, all) => seg.length > 0 || (index > 0 && index < all.length - 1))
        .map((seg) => awsEncode(seg))
        .join('/');
}

export function normalizePosEndpoint(raw: unknown): string {
    return String(raw ?? '')
        .trim()
        .replace(/^https?:\/\//i, '')
        .replace(/\/+$/, '');
}

export function isPosHostedHttpUrl(url: string | undefined | null): boolean {
    return /piflow\.xyz/i.test(String(url || ''));
}

function amzDateToMs(stamp: string): number {
    const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(stamp);
    if (!m) return 0;
    return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]));
}

function formatAmz(now: Date): { amz: string; date: string } {
    const y = now.getUTCFullYear();
    const mo = String(now.getUTCMonth() + 1).padStart(2, '0');
    const d = String(now.getUTCDate()).padStart(2, '0');
    const h = String(now.getUTCHours()).padStart(2, '0');
    const mi = String(now.getUTCMinutes()).padStart(2, '0');
    const s = String(now.getUTCSeconds()).padStart(2, '0');
    const date = `${y}${mo}${d}`;
    return { amz: `${date}T${h}${mi}${s}Z`, date };
}

export function posSignatureHex(args: {
    method: string;
    canonicalUri: string;
    canonicalQuery: string;
    headers: Array<[string, string]>;
    payloadHash: string;
    secret: string;
    amzDate: string;
    region?: string;
}): string {
    const headers = [...args.headers].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    const canonicalHeaders = headers.map(([name, value]) => `${name}:${value}\n`).join('');
    const signed = headers.map(([name]) => name).join(';');
    const canonical = [
        args.method,
        args.canonicalUri,
        args.canonicalQuery,
        canonicalHeaders,
        signed,
        args.payloadHash,
    ].join('\n');
    const date = args.amzDate.slice(0, 8);
    const region = args.region || POS_S3_REGION;
    const scope = `${date}/${region}/s3/aws4_request`;
    const stringToSign = `AWS4-HMAC-SHA256\n${args.amzDate}\n${scope}\n${sha256Hex(canonical)}`;
    const keyHex = awsSigningKeyHex(args.secret, date, region, 's3');
    const key = new Uint8Array(keyHex.match(/../g)!.map((b) => parseInt(b, 16)));
    return bytesToHex(hmacSha256(key, new TextEncoder().encode(stringToSign)));
}

const presignCache = new Map<string, { url: string; refreshAfter: number }>();
const PRESIGN_CACHE_MAX = 2000;

export function presignPosGetUrl(args: {
    endpoint: string;
    bucket: string;
    objectKey: string;
    accessKeyId: string;
    accessKeySecret: string;
    now?: Date;
}): string {
    const endpoint = normalizePosEndpoint(args.endpoint);
    const bucket = String(args.bucket || '').trim();
    const objectKey = String(args.objectKey || '').replace(/^\/+/, '');
    const accessKeyId = String(args.accessKeyId || '').trim();
    const secret = String(args.accessKeySecret || '').trim();
    const unsigned = `https://${endpoint}/${encodePosPath(bucket)}/${encodePosPath(objectKey)}`;
    if (!endpoint || !bucket || !objectKey || !accessKeyId || !secret) return unsigned;
    const cacheKey = `${endpoint}\n${bucket}\n${objectKey}\n${accessKeyId}`;
    const now = args.now ?? new Date();
    const hit = presignCache.get(cacheKey);
    if (!args.now && hit && hit.refreshAfter > now.getTime()) return hit.url;
    // 未显式指定 now 时将签名基准对齐到 UTC 整天（00:00:00Z），保持同日签名 URL 稳定可命中浏览器 HTTP 缓存
    const signBase = args.now
        ? now
        : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0));
    const { amz, date } = formatAmz(signBase);
    const scope = `${date}/${POS_S3_REGION}/s3/aws4_request`;
    const credential = `${accessKeyId}/${scope}`;
    const query = [
        ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
        ['X-Amz-Credential', credential],
        ['X-Amz-Date', amz],
        ['X-Amz-Expires', String(PRESIGN_SECONDS)],
        ['X-Amz-SignedHeaders', 'host'],
    ]
        .map(([k, v]) => `${awsEncode(k)}=${awsEncode(v)}`)
        .join('&');
    const canonicalUri = `/${encodePosPath(bucket)}/${encodePosPath(objectKey)}`;
    const signature = posSignatureHex({
        method: 'GET',
        canonicalUri,
        canonicalQuery: query,
        headers: [['host', endpoint]],
        payloadHash: 'UNSIGNED-PAYLOAD',
        secret,
        amzDate: amz,
    });
    const url = `${unsigned}?${query}&X-Amz-Signature=${signature}`;
    if (presignCache.size >= PRESIGN_CACHE_MAX) {
        const oldest = presignCache.keys().next().value;
        if (oldest !== undefined) presignCache.delete(oldest);
    }
    presignCache.set(cacheKey, {
        url,
        refreshAfter: signBase.getTime() + PRESIGN_SECONDS * 1000 - REFRESH_MARGIN_MS,
    });
    return url;
}

/** 从路径式 POS 地址取出对象键，去掉桶名和预签名查询参数。 */
export function posObjectKeyFromPublicUrl(url: string, bucket: string): string | null {
    try {
        const key = objectKeyFromPosUrl(url, bucket);
        return key || null;
    } catch {
        return null;
    }
}

function objectKeyFromPosUrl(url: string, bucket: string): string {
    const parsed = new URL(url);
    const prefix = `/${encodePosPath(bucket)}/`;
    const path = parsed.pathname.startsWith(prefix)
        ? parsed.pathname.slice(prefix.length)
        : parsed.pathname.replace(/^\/+/, '');
    return path
        .split('/')
        .map((seg) => {
            try {
                return decodeURIComponent(seg);
            } catch {
                return seg;
            }
        })
        .join('/');
}

function presignStillFresh(url: string, now: number): boolean {
    try {
        const parsed = new URL(url);
        const stamp = parsed.searchParams.get('X-Amz-Date') || '';
        const expires = Number(parsed.searchParams.get('X-Amz-Expires') || 0);
        const start = amzDateToMs(stamp);
        if (!start || !expires) return false;
        return start + expires * 1000 - REFRESH_MARGIN_MS > now;
    } catch {
        return false;
    }
}

/** 私有桶链接过期前原样返回，避免每次渲染都换签名把图片打回去重新加载。 */
export function refreshPosDisplayUrl(
    url: string,
    cfg: { endpoint?: string; bucket?: string; accessKeyId?: string; accessKeySecret?: string },
): string {
    const raw = String(url || '').trim();
    if (!isPosHostedHttpUrl(raw)) return raw;
    if (presignStillFresh(raw, Date.now())) return raw;
    const bucket = String(cfg.bucket || '').trim();
    const endpoint = String(cfg.endpoint || '').trim();
    if (!bucket || !endpoint || !cfg.accessKeySecret?.trim()) return raw;
    try {
        const objectKey = objectKeyFromPosUrl(raw, bucket);
        if (!objectKey) return raw;
        return presignPosGetUrl({
            endpoint,
            bucket,
            objectKey,
            accessKeyId: cfg.accessKeyId || '',
            accessKeySecret: cfg.accessKeySecret || '',
        });
    } catch {
        return raw;
    }
}
