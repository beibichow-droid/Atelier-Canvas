/**
 * 纯七牛云零服务器画布分享码编解码。
 *
 * 紧凑二进制结构（经确定性掩码混淆 + CRC16 校验）：
 *   [version: 1B = 0x01]
 *   [flags: 1B   bit0 = https(1) / http(0)]
 *   [domainLen: 1B]
 *   [shareIdLen: 1B]
 *   [domain UTF-8 bytes]
 *   [shareId ASCII bytes]
 *   [crc16-ccitt: 2B big-endian]
 *
 * 注意：混淆仅用于避免分享码肉眼直接暴露域名，不替代传输层隐藏。
 */

export const CANVAS_SHARE_CODE_PREFIX = 'ATL1-';

export type DecodedCanvasShareCode = {
    version: 1;
    scheme: 'http' | 'https';
    domain: string;
    shareId: string;
};

const SHARE_CODE_VERSION = 1;
const FLAG_HTTPS = 0x01;
const MASK_SEED = new Uint8Array([
    0x5a, 0xa3, 0x19, 0x7c, 0xe2, 0x4b, 0x8d, 0x36,
    0xc5, 0x0f, 0x91, 0x6e, 0x24, 0xd8, 0x73, 0xb7,
]);

const SHARE_ID_RE = /^[a-zA-Z0-9_-]{8,32}$/;
const DOMAIN_RE = /^[a-z0-9.-]+(:\d{1,5})?$/i;

function crc16Ccitt(bytes: Uint8Array): number {
    let crc = 0xffff;
    for (let i = 0; i < bytes.length; i += 1) {
        crc ^= bytes[i] << 8;
        for (let b = 0; b < 8; b += 1) {
            crc = (crc & 0x8000) !== 0 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
        }
    }
    return crc;
}

function applyMask(bytes: Uint8Array): Uint8Array {
    const out = new Uint8Array(bytes.length);
    for (let i = 0; i < bytes.length; i += 1) {
        const key = (MASK_SEED[i % MASK_SEED.length] ^ ((i * 37) & 0xff)) & 0xff;
        out[i] = bytes[i] ^ key;
    }
    return out;
}

function bytesToBase64Url(bytes: Uint8Array): string {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 1) {
        binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(input: string): Uint8Array {
    const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (normalized.length % 4)) % 4;
    const padded = normalized + '='.repeat(padLen);
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
        out[i] = binary.charCodeAt(i);
    }
    return out;
}

export function normalizeShareDomainInput(raw: string): string {
    let value = String(raw || '').trim();
    value = value.replace(/^https?\(s\):\/\//i, '');
    value = value.replace(/^https?:\/\//i, '');
    value = value.replace(/^\/+/, '');
    const host = value.split(/[/?#]/)[0]?.trim() ?? '';
    return host.replace(/\/+$/, '').toLowerCase();
}

export function generateCanvasShareId(): string {
    const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
    const length = 12;
    const buf = new Uint8Array(length);
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
        crypto.getRandomValues(buf);
    } else {
        for (let i = 0; i < length; i += 1) {
            buf[i] = Math.floor(Math.random() * 256);
        }
    }
    let id = '';
    for (let i = 0; i < length; i += 1) {
        id += alphabet[buf[i] % alphabet.length];
    }
    return id;
}

export function buildCanvasShareSnapshotObjectKey(shareId: string): string {
    return `shared-canvases/${shareId}/snapshot.json`;
}

export function buildCanvasShareMediaObjectKey(shareId: string, fileName: string): string {
    return `shared-canvases/${shareId}/m/${fileName}`;
}

export function encodeCanvasShareCode(input: {
    scheme: 'http' | 'https';
    domain: string;
    shareId: string;
}): string {
    const domain = normalizeShareDomainInput(input.domain);
    const shareId = String(input.shareId || '').trim();
    if (!domain || !DOMAIN_RE.test(domain)) {
        throw new Error('七牛云外链域名无效，无法生成分享码');
    }
    if (!SHARE_ID_RE.test(shareId)) {
        throw new Error('分享 ID 格式无效');
    }
    const encoder = new TextEncoder();
    const domainBytes = encoder.encode(domain);
    const shareIdBytes = encoder.encode(shareId);
    if (domainBytes.length > 255 || shareIdBytes.length > 255) {
        throw new Error('域名或分享 ID 过长，无法生成分享码');
    }

    const bodyLen = 4 + domainBytes.length + shareIdBytes.length;
    const raw = new Uint8Array(bodyLen + 2);
    raw[0] = SHARE_CODE_VERSION;
    raw[1] = input.scheme === 'https' ? FLAG_HTTPS : 0;
    raw[2] = domainBytes.length;
    raw[3] = shareIdBytes.length;
    raw.set(domainBytes, 4);
    raw.set(shareIdBytes, 4 + domainBytes.length);

    const crc = crc16Ccitt(raw.subarray(0, bodyLen));
    raw[bodyLen] = (crc >> 8) & 0xff;
    raw[bodyLen + 1] = crc & 0xff;

    return `${CANVAS_SHARE_CODE_PREFIX}${bytesToBase64Url(applyMask(raw))}`;
}

export function decodeCanvasShareCode(rawCode: string): DecodedCanvasShareCode {
    const cleaned = String(rawCode || '').replace(/[\s\u200b\ufeff\u3000]+/g, '');
    if (!cleaned) {
        throw new Error('请输入分享码');
    }
    if (!cleaned.startsWith(CANVAS_SHARE_CODE_PREFIX)) {
        throw new Error('分享码格式无效（应以 ATL1- 开头）');
    }
    const payload = cleaned.slice(CANVAS_SHARE_CODE_PREFIX.length);
    if (!payload) {
        throw new Error('分享码内容为空');
    }
    let masked: Uint8Array;
    try {
        masked = base64UrlToBytes(payload);
    } catch {
        throw new Error('分享码无法解析，请确认是否完整复制');
    }
    if (masked.length < 7) {
        throw new Error('分享码长度不正确，请确认是否完整复制');
    }
    const raw = applyMask(masked);
    const bodyLen = raw.length - 2;
    const expectedCrc = (raw[bodyLen] << 8) | raw[bodyLen + 1];
    const actualCrc = crc16Ccitt(raw.subarray(0, bodyLen));
    if (expectedCrc !== actualCrc) {
        throw new Error('分享码校验失败，请确认没有漏字或修改');
    }

    const version = raw[0];
    if (version !== SHARE_CODE_VERSION) {
        throw new Error('不支持的分享码版本，请更新客户端后重试');
    }
    const flags = raw[1];
    const domainLen = raw[2];
    const shareIdLen = raw[3];
    if (4 + domainLen + shareIdLen !== bodyLen || domainLen === 0 || shareIdLen === 0) {
        throw new Error('分享码结构已损坏');
    }

    const decoder = new TextDecoder();
    const domain = normalizeShareDomainInput(decoder.decode(raw.subarray(4, 4 + domainLen)));
    const shareId = decoder.decode(raw.subarray(4 + domainLen, bodyLen));
    if (!domain || !DOMAIN_RE.test(domain) || !SHARE_ID_RE.test(shareId)) {
        throw new Error('分享码包含无效地址');
    }

    return {
        version: 1,
        scheme: (flags & FLAG_HTTPS) !== 0 ? 'https' : 'http',
        domain,
        shareId,
    };
}

export function buildCanvasShareSnapshotUrl(decoded: DecodedCanvasShareCode, cacheBust?: number): string {
    const key = buildCanvasShareSnapshotObjectKey(decoded.shareId);
    const base = `${decoded.scheme}://${decoded.domain}/${key}`;
    return cacheBust !== undefined ? `${base}?v=${cacheBust}` : base;
}
