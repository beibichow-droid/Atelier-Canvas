/**
 * MiniMax H3 Max Director（Comfly / WMA WebRTC → minimax/h3-max/director）
 * 文档要求用 fal.realtime.open(wma(...))，禁止 fal.run / queue。
 */

import { fetchWithTauriProxy } from './tauriProxy';
import { getFalPrefix, normalizeBaseUrl } from './falComflyApi';
import {
    MINIMAX_H3_MAX_FAL_DIRECTOR_PATH,
    MINIMAX_H3_MAX_FAL_DIRECTOR_RATIOS,
    MINIMAX_H3_MAX_FAL_REF_DIRECTOR_MAX_AUDIO,
    MINIMAX_H3_MAX_FAL_REF_DIRECTOR_MAX_IMAGES,
    MINIMAX_H3_MAX_FAL_REF_DIRECTOR_PATH,
    normalizeMiniMaxH3MaxFalRefDirectorResolution,
    resolveMiniMaxH3MaxFalAspectRatio,
    resolveMiniMaxH3MaxFalResolution,
} from './minimaxH3MaxFal';

export const MINIMAX_H3_MAX_DIRECTOR_APP_ID = MINIMAX_H3_MAX_FAL_DIRECTOR_PATH;
export const MINIMAX_H3_MAX_REFERENCE_DIRECTOR_APP_ID = MINIMAX_H3_MAX_FAL_REF_DIRECTOR_PATH;
export const WMA_OFFICIAL_BASE = 'https://wma.fal.run';
export const WMA_GATEWAY_UNAVAILABLE_MSG =
    '导演模式当前不可用：Comfly 网关没有转发 Fal 的 WMA 实时通道（wma.fal.run）。请改用 Turbo 或普通生成。';

export type H3MaxDirectorStatus =
    | 'idle'
    | 'connecting'
    | 'live'
    | 'stopping'
    | 'error';

export type H3MaxDirectorConfigurePayload = {
    type: 'configure';
    protocol_version: 1;
    prompt_version: number;
    prompt: string;
    resolution?: '480p' | '768p';
    aspect_ratio?: '16:9' | '9:16' | '1:1';
    image_url?: string | null;
    memory?: number;
    seed?: number | null;
};

export type H3MaxDirectorServerMessage = {
    type?: string;
    error?: string;
    code?: string;
    prompt_version?: number;
    playback_seconds?: number;
    generation_seconds?: number;
    reason?: string;
    [key: string]: unknown;
};

export function resolveMiniMaxH3MaxDirectorResolution(
    resolution: string | undefined,
): '480p' | '768p' {
    return resolveMiniMaxH3MaxFalResolution(resolution) === '480P' ? '480p' : '768p';
}

export function resolveMiniMaxH3MaxDirectorAspectRatio(
    ratio: string | undefined,
): '16:9' | '9:16' | '1:1' {
    const mapped = resolveMiniMaxH3MaxFalAspectRatio(ratio, 'director');
    if ((MINIMAX_H3_MAX_FAL_DIRECTOR_RATIOS as readonly string[]).includes(mapped)) {
        return mapped as '16:9' | '9:16' | '1:1';
    }
    return '16:9';
}

export function buildMiniMaxH3MaxDirectorConfigure(params: {
    prompt: string;
    promptVersion: number;
    resolution?: string;
    ratio?: string;
    imageUrl?: string | null;
    memory?: number;
    seed?: number | null;
}): H3MaxDirectorConfigurePayload {
    const prompt = String(params.prompt || '').trim();
    const payload: H3MaxDirectorConfigurePayload = {
        type: 'configure',
        protocol_version: 1,
        prompt_version: Math.max(1, Math.round(params.promptVersion || 1)),
        prompt: prompt || 'A continuous original live-action stream.',
        resolution: resolveMiniMaxH3MaxDirectorResolution(params.resolution),
        aspect_ratio: resolveMiniMaxH3MaxDirectorAspectRatio(params.ratio),
        memory: Math.min(50, Math.max(1, Math.round(params.memory ?? 12))),
    };
    if (params.imageUrl) payload.image_url = params.imageUrl;
    if (params.seed != null && Number.isFinite(params.seed)) payload.seed = params.seed;
    return payload;
}

export type H3MaxReferenceDirectorImage = {
    name: string;
    url: string;
};

export type H3MaxReferenceDirectorConfigurePayload = {
    type: 'configure';
    protocol_version: 1;
    prompt_version: number;
    prompt: string;
    resolution: '480p' | '544p' | '640p' | '704p' | '768p' | '1080p' | '1440p';
    aspect_ratio: '16:9' | '9:16' | '1:1';
    reference_images: H3MaxReferenceDirectorImage[];
    reference_audio_urls?: string[];
    memory: number;
};

export function mapMiniMaxH3MaxReferenceDirectorResolution(
    resolution: string | undefined,
): H3MaxReferenceDirectorConfigurePayload['resolution'] {
    return normalizeMiniMaxH3MaxFalRefDirectorResolution(resolution).toLowerCase() as H3MaxReferenceDirectorConfigurePayload['resolution'];
}

export function buildMiniMaxH3MaxReferenceDirectorConfigure(params: {
    prompt: string;
    promptVersion: number;
    resolution?: string;
    ratio?: string;
    referenceImages?: Array<{ url: string; name?: string }>;
    referenceAudioUrls?: string[];
    memory?: number;
}): H3MaxReferenceDirectorConfigurePayload {
    const prompt = String(params.prompt || '').trim();
    const images = (params.referenceImages || [])
        .map((item, index) => {
            const url = String(item?.url || '').trim();
            if (!url) return null;
            const name = String(item.name || `Image ${index + 1}`).trim().slice(0, 64) || `Image ${index + 1}`;
            return { name, url };
        })
        .filter((item): item is H3MaxReferenceDirectorImage => Boolean(item))
        .slice(0, MINIMAX_H3_MAX_FAL_REF_DIRECTOR_MAX_IMAGES);
    const audio = (params.referenceAudioUrls || [])
        .map((url) => String(url || '').trim())
        .filter(Boolean)
        .slice(0, MINIMAX_H3_MAX_FAL_REF_DIRECTOR_MAX_AUDIO);
    const payload: H3MaxReferenceDirectorConfigurePayload = {
        type: 'configure',
        protocol_version: 1,
        prompt_version: Math.max(1, Math.round(params.promptVersion || 1)),
        prompt: prompt || 'A continuous original live-action stream.',
        resolution: mapMiniMaxH3MaxReferenceDirectorResolution(params.resolution),
        aspect_ratio: resolveMiniMaxH3MaxDirectorAspectRatio(params.ratio),
        reference_images: images,
        memory: Math.min(50, Math.max(1, Math.round(params.memory ?? 12))),
    };
    if (audio.length > 0) payload.reference_audio_urls = audio;
    return payload;
}

const AUDIO_URL_RE = /\.(mp3|wav|m4a|aac|ogg|flac)(\?|$)/i;
const VIDEO_URL_RE = /\.(mp4|webm|mov|mkv|m4v)(\?|$)/i;

/** 参考导演：最多 9 张图、3 段音频。不上传。 */
export function pickMiniMaxH3MaxReferenceDirectorSources(params: {
    refImages: string[];
    refMetaByRawUrl?: Map<string, { type?: string }>;
    audioPortRef?: string | null;
}): { imageUrls: string[]; audioUrls: string[] } {
    const images: string[] = [];
    const audios: string[] = [];
    const seen = new Set<string>();
    const push = (raw: string, hinted?: string) => {
        const url = String(raw || '').trim();
        if (!url || seen.has(url)) return;
        const meta = hinted || params.refMetaByRawUrl?.get(url)?.type;
        const audio = meta === 'audio' || AUDIO_URL_RE.test(url);
        const video = meta === 'video' || VIDEO_URL_RE.test(url);
        if (video) return;
        seen.add(url);
        if (audio) {
            if (audios.length < MINIMAX_H3_MAX_FAL_REF_DIRECTOR_MAX_AUDIO) audios.push(url);
            return;
        }
        if (images.length < MINIMAX_H3_MAX_FAL_REF_DIRECTOR_MAX_IMAGES) images.push(url);
    };
    for (const url of params.refImages) push(url);
    if (params.audioPortRef) push(params.audioPortRef, 'audio');
    if (params.refMetaByRawUrl) {
        for (const [url, meta] of params.refMetaByRawUrl) push(url, meta.type);
    }
    return { imageUrls: images, audioUrls: audios };
}

export function stripWmaAuthScheme(apiKey: string): string {
    return String(apiKey || '')
        .trim()
        .replace(/^(Bearer|Key|Token)\s+/i, '')
        .trim();
}

/** Fal 官方密钥形如 uuid:uuid；Comfly 等网关是 sk- 开头的 Bearer token。 */
export function isFalNativeApiKey(apiKey: string): boolean {
    const key = stripWmaAuthScheme(apiKey);
    if (!key || /^sk[-_]/i.test(key)) return false;
    return /^[0-9a-f]{8,}[-0-9a-f]*:.+/i.test(key) || (key.includes(':') && !/\s/.test(key));
}

export function isOfficialWmaHost(url: string): boolean {
    return /(?:^|\/\/)(?:[\w-]+\.)*fal\.run(?:[:/]|$)/i.test(url) || /(?:^|\/\/)(?:[\w-]+\.)*fal\.ai(?:[:/]|$)/i.test(url);
}

function gatewayOrigin(baseUrl: string): string {
    return normalizeBaseUrl(baseUrl).replace(/\/fal\/?$/i, '');
}

export type WmaAuthScheme = 'Bearer' | 'Key';

export type WmaSignalingRoute = {
    id: string;
    sessionUrl: string;
    heartbeatUrl: string;
    sessionHeaders: Record<string, string>;
    heartbeatHeaders: Record<string, string>;
};

function jsonAuthHeaders(scheme: WmaAuthScheme, apiKey: string): Record<string, string> {
    return {
        Authorization: `${scheme} ${stripWmaAuthScheme(apiKey)}`,
        'Content-Type': 'application/json',
    };
}

function gatewayWmaRoute(base: string, apiKey: string, scheme: WmaAuthScheme = 'Bearer'): WmaSignalingRoute {
    const headers = jsonAuthHeaders(scheme, apiKey);
    return {
        id: `${base}:${scheme}`,
        sessionUrl: `${base}/session`,
        heartbeatUrl: `${base}/session/heartbeat`,
        sessionHeaders: headers,
        heartbeatHeaders: headers,
    };
}

/**
 * Comfly 把 /fal/{app}/session 当成 Fal 应用名，/wma 则回官网 HTML。
 * 只探一次 /fal/wma（网关以后若开通即可用）；Comfly 密钥绝不直连 wma.fal.run。
 */
export function getWmaSignalingRoutes(baseUrl: string, apiKey: string): WmaSignalingRoute[] {
    const origin = gatewayOrigin(baseUrl);
    const falPrefix = getFalPrefix(baseUrl);
    const routes: WmaSignalingRoute[] = [];
    const seen = new Set<string>();
    const push = (route: WmaSignalingRoute) => {
        if (seen.has(route.id)) return;
        seen.add(route.id);
        routes.push(route);
    };

    if (origin && !isOfficialWmaHost(origin)) {
        push(gatewayWmaRoute(`${falPrefix}/wma`, apiKey));
    }

    if (isFalNativeApiKey(apiKey) || isOfficialWmaHost(origin)) {
        push(gatewayWmaRoute(WMA_OFFICIAL_BASE, apiKey, 'Key'));
    }
    return routes;
}

export function getWmaPrefixCandidates(baseUrl: string): string[] {
    const origin = gatewayOrigin(baseUrl);
    const falPrefix = getFalPrefix(baseUrl);
    const out: string[] = [];
    if (origin && !isOfficialWmaHost(origin)) {
        out.push(`${falPrefix}/wma`);
        out.push(`${origin}/wma`);
    }
    if (isOfficialWmaHost(origin)) out.push(WMA_OFFICIAL_BASE);
    return [...new Set(out)];
}

export function isHtmlLikeText(text: string): boolean {
    const t = String(text || '').trim();
    return /^<!doctype html/i.test(t) || /^<html[\s>]/i.test(t) || /<(head|meta|title)[\s>]/i.test(t);
}

function unwrapJsonError(value: unknown, depth = 0): string {
    if (value == null || depth > 4) return '';
    if (typeof value === 'string') return value.trim();
    if (Array.isArray(value)) {
        return value.map((item) => unwrapJsonError(item, depth + 1)).filter(Boolean).join('; ');
    }
    if (typeof value === 'object') {
        const o = value as Record<string, unknown>;
        return (
            unwrapJsonError(o.message, depth + 1) ||
            unwrapJsonError(o.msg, depth + 1) ||
            unwrapJsonError(o.detail, depth + 1) ||
            unwrapJsonError(o.error, depth + 1)
        );
    }
    return '';
}

export function extractWmaErrorMessage(json: Record<string, unknown>, text: string, status: number): string {
    const nested =
        unwrapJsonError(json.detail) ||
        unwrapJsonError(json.error) ||
        unwrapJsonError(json.message) ||
        unwrapJsonError(json.msg);
    if (nested && !isHtmlLikeText(nested)) return nested.slice(0, 240);
    if (isHtmlLikeText(text) || isHtmlLikeText(nested)) return `HTTP ${status} HTML`;
    const stripped = String(text || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (stripped && !isHtmlLikeText(stripped)) return stripped.slice(0, 240);
    return `HTTP ${status}`;
}

export function friendlyWmaAuthError(raw: string): string {
    const msg = String(raw || '');
    if (
        isHtmlLikeText(msg) ||
        /HTML\b|model_not_found|Application .+ not found|Upstream error|unsupported auth scheme|invalid token|401|unauthorized/i.test(
            msg,
        )
    ) {
        return WMA_GATEWAY_UNAVAILABLE_MSG;
    }
    return msg;
}

export async function postWmaJson(
    url: string,
    headers: Record<string, string>,
    body: Record<string, unknown>,
): Promise<{ ok: boolean; status: number; json: Record<string, unknown>; text: string }> {
    const resp = await fetchWithTauriProxy(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        redirect: 'manual',
    });
    const text = await resp.text();
    let json: Record<string, unknown> = {};
    try {
        json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
        json = { error: isHtmlLikeText(text) ? `HTTP ${resp.status} HTML` : text.slice(0, 300) };
    }
    return { ok: resp.ok, status: resp.status, json, text };
}

const WMA_FALLBACK_ICE: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }];

/** 与 @fal-ai/client wma.js 一致：POST {base}/ice {app_id} → { ice_servers }，失败退回 STUN。 */
export async function fetchWmaIceServers(
    routes: WmaSignalingRoute[],
    appId: string,
): Promise<RTCIceServer[]> {
    for (const route of routes) {
        const url = route.sessionUrl.replace(/\/session$/, '/ice');
        try {
            const result = await postWmaJson(url, route.sessionHeaders, { app_id: appId });
            const list = result.json.ice_servers;
            if (result.ok && Array.isArray(list) && list.length > 0) {
                console.log('[H3 Max Director] ICE servers', { id: route.id, count: list.length });
                return list as RTCIceServer[];
            }
            console.warn('[H3 Max Director] /ice unavailable', { id: route.id, status: result.status });
        } catch (e) {
            console.warn('[H3 Max Director] /ice threw', { id: route.id, error: String(e) });
        }
    }
    return WMA_FALLBACK_ICE;
}

export async function waitIceGatheringComplete(pc: RTCPeerConnection, timeoutMs = 5000): Promise<void> {
    if (pc.iceGatheringState === 'complete') return;
    await new Promise<void>((resolve) => {
        const timer = window.setTimeout(resolve, timeoutMs);
        const onChange = () => {
            if (pc.iceGatheringState === 'complete') {
                window.clearTimeout(timer);
                pc.removeEventListener('icegatheringstatechange', onChange);
                resolve();
            }
        };
        pc.addEventListener('icegatheringstatechange', onChange);
    });
}

export type MiniMaxH3MaxDirectorSession = {
    nodeId: string;
    status: H3MaxDirectorStatus;
    promptVersion: number;
    stream: MediaStream | null;
    playbackSeconds: number;
    errorMsg: string;
    sendPrompt: (prompt: string, extra?: Record<string, unknown>) => boolean;
    stop: () => Promise<void>;
};

type SessionInternal = MiniMaxH3MaxDirectorSession & {
    pc: RTCPeerConnection;
    dc: RTCDataChannel | null;
    route: WmaSignalingRoute | null;
    sessionId: string;
    heartbeat: number | null;
    pingTimer: number | null;
    pending: string[];
    closed: boolean;
    onUpdate: () => void;
};

const sessions = new Map<string, SessionInternal>();
const listeners = new Set<() => void>();
let directorEpoch = 0;

function emit(): void {
    directorEpoch += 1;
    for (const l of listeners) l();
}

export function getH3MaxDirectorEpoch(): number {
    return directorEpoch;
}

export function subscribeH3MaxDirectorSessions(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function getH3MaxDirectorSession(nodeId: string): MiniMaxH3MaxDirectorSession | null {
    return sessions.get(nodeId) ?? null;
}

export function getH3MaxDirectorSnapshot(): Record<string, MiniMaxH3MaxDirectorSession> {
    const out: Record<string, MiniMaxH3MaxDirectorSession> = {};
    for (const [id, s] of sessions) {
        out[id] = s;
    }
    return out;
}

function dcSend(session: SessionInternal, payload: Record<string, unknown>): boolean {
    const raw = JSON.stringify(payload);
    if (session.dc && session.dc.readyState === 'open') {
        session.dc.send(raw);
        return true;
    }
    session.pending.push(raw);
    return false;
}

function flushPending(session: SessionInternal): void {
    if (!session.dc || session.dc.readyState !== 'open') return;
    while (session.pending.length > 0) {
        session.dc.send(session.pending.shift() as string);
    }
}

function attachDataChannel(session: SessionInternal, dc: RTCDataChannel): void {
    session.dc = dc;
    dc.onopen = () => {
        flushPending(session);
        session.onUpdate();
    };
    dc.onmessage = (ev) => {
        const raw = typeof ev.data === 'string' ? ev.data : '';
        if (!raw) return;
        let msg: H3MaxDirectorServerMessage = {};
        try {
            msg = JSON.parse(raw) as H3MaxDirectorServerMessage;
        } catch {
            return;
        }
        const type = String(msg.type || '');
        if (type === 'configured' || type === 'session_info') {
            session.status = 'live';
            session.onUpdate();
            emit();
        } else if (type === 'chunk' && typeof msg.playback_seconds === 'number') {
            session.playbackSeconds = msg.playback_seconds;
            session.onUpdate();
            emit();
        } else if (type === 'prompt_applied' && typeof msg.prompt_version === 'number') {
            session.promptVersion = Math.max(session.promptVersion, msg.prompt_version);
            session.onUpdate();
        } else if (type === 'error' || type === 'prompt_rejected') {
            session.status = 'error';
            session.errorMsg = String(msg.error || msg.reason || msg.code || '导演会话失败');
            session.onUpdate();
            emit();
        } else if (type === 'stream_exhausted') {
            void closeInternal(session, false);
        }
    };
}

async function closeInternal(session: SessionInternal, sendStop: boolean): Promise<void> {
    if (session.closed) return;
    session.closed = true;
    const failed = session.status === 'error';
    session.status = 'stopping';
    if (session.heartbeat != null) {
        window.clearInterval(session.heartbeat);
        session.heartbeat = null;
    }
    if (session.pingTimer != null) {
        window.clearInterval(session.pingTimer);
        session.pingTimer = null;
    }
    try {
        if (sendStop && session.dc && session.dc.readyState === 'open') {
            session.dc.send(JSON.stringify({ type: 'stop' }));
        }
    } catch {
        /* ignore */
    }
    try {
        session.dc?.close();
    } catch {
        /* ignore */
    }
    try {
        session.pc.getReceivers().forEach((r) => r.track?.stop());
        session.pc.close();
    } catch {
        /* ignore */
    }
    session.stream = null;
    if (failed && session.errorMsg) {
        session.status = 'error';
    } else {
        session.status = 'idle';
        sessions.delete(session.nodeId);
    }
    session.onUpdate();
    emit();
}

export async function stopH3MaxDirectorSession(nodeId: string): Promise<void> {
    const session = sessions.get(nodeId);
    if (!session) return;
    await closeInternal(session, true);
}

export async function startH3MaxDirectorSession(params: {
    nodeId: string;
    apiKey: string;
    baseUrl: string;
    appId?: string;
    configure: H3MaxDirectorConfigurePayload | H3MaxReferenceDirectorConfigurePayload;
    onUpdate?: () => void;
}): Promise<MiniMaxH3MaxDirectorSession> {
    const existing = sessions.get(params.nodeId);
    if (existing && (existing.status === 'live' || existing.status === 'connecting')) {
        return existing;
    }
    if (existing) await closeInternal(existing, false);

    const appId = params.appId || MINIMAX_H3_MAX_DIRECTOR_APP_ID;
    const routes = getWmaSignalingRoutes(params.baseUrl, params.apiKey);
    // 必须在 createOffer 前拿到 TURN：只有 STUN 时国内网络常常信令成功、扣费，但媒体打不通
    const iceServers = await fetchWmaIceServers(routes, appId);
    const pc = new RTCPeerConnection({ iceServers });
    pc.addTransceiver('video', { direction: 'recvonly' });
    pc.addTransceiver('audio', { direction: 'recvonly' });

    const session: SessionInternal = {
        nodeId: params.nodeId,
        status: 'connecting',
        promptVersion: params.configure.prompt_version,
        stream: null,
        playbackSeconds: 0,
        errorMsg: '',
        pc,
        dc: null,
        route: null,
        sessionId: '',
        heartbeat: null,
        pingTimer: null,
        pending: [],
        closed: false,
        onUpdate: params.onUpdate || (() => undefined),
        sendPrompt: (prompt: string, extra?: Record<string, unknown>) => {
            const next = String(prompt || '').trim();
            if (!next) return false;
            session.promptVersion += 1;
            return dcSend(session, {
                type: 'prompt',
                prompt_version: session.promptVersion,
                prompt: next,
                ...(extra || {}),
            });
        },
        stop: () => closeInternal(session, true),
    };

    const clientDc = pc.createDataChannel('control');
    attachDataChannel(session, clientDc);
    // fal 官方客户端只用自建的 "control" 通道；服务端推来的其它通道不覆盖它
    pc.ondatachannel = (ev) => {
        if (!session.dc || session.dc.readyState === 'closed') attachDataChannel(session, ev.channel);
    };
    pc.ontrack = (ev) => {
        const stream = session.stream || new MediaStream();
        if (!stream.getTracks().includes(ev.track)) stream.addTrack(ev.track);
        session.stream = stream;
        if (session.status === 'connecting') session.status = 'live';
        session.onUpdate();
        emit();
    };
    pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed') {
            console.warn('[H3 Max Director] WebRTC failed', {
                ice: pc.iceConnectionState,
                hasStream: Boolean(session.stream),
            });
            session.status = 'error';
            session.errorMsg = session.stream
                ? '导演会话连接中断'
                : '导演画面通道连接失败（WebRTC 媒体未打通，可能是网络屏蔽 UDP / 无可用 TURN 中继）';
            session.onUpdate();
            emit();
            void closeInternal(session, false);
        }
    };

    sessions.set(params.nodeId, session);
    emit();

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await waitIceGatheringComplete(pc);
    const local = pc.localDescription;
    if (!local?.sdp) {
        await closeInternal(session, false);
        throw new Error('无法创建 WebRTC offer');
    }

    const body = {
        app_id: appId,
        sdp: local.sdp,
        type: local.type,
    };
    let lastErr = routes.length === 0 ? WMA_GATEWAY_UNAVAILABLE_MSG : '无法连接导演会话';
    let chosen: { route: WmaSignalingRoute; json: Record<string, unknown> } | null = null;
    for (const route of routes) {
        try {
            console.log('[H3 Max Director] WMA signaling', {
                id: route.id,
                url: route.sessionUrl,
                auth: String(route.sessionHeaders.Authorization || '').split(' ')[0],
            });
            const result = await postWmaJson(route.sessionUrl, route.sessionHeaders, body);
            if (result.ok && typeof result.json.sdp === 'string' && result.json.sdp.trim()) {
                chosen = { route, json: result.json };
                break;
            }
            lastErr = extractWmaErrorMessage(result.json, result.text, result.status) || lastErr;
            console.warn('[H3 Max Director] signaling failed', {
                id: route.id,
                status: result.status,
                error: lastErr,
            });
        } catch (e) {
            lastErr = e instanceof Error ? e.message : String(e);
            console.warn('[H3 Max Director] signaling threw', { id: route.id, error: lastErr });
        }
    }
    if (!chosen) {
        const err = friendlyWmaAuthError(lastErr);
        session.errorMsg = err;
        session.status = 'error';
        session.onUpdate();
        emit();
        await closeInternal(session, false);
        throw new Error(err);
    }

    session.route = chosen.route;
    session.sessionId = String(chosen.json.session_id || '');
    await pc.setRemoteDescription(
        new RTCSessionDescription({
            sdp: String(chosen.json.sdp),
            type: (chosen.json.type as RTCSdpType) || 'answer',
        }),
    );

    dcSend(session, params.configure as unknown as Record<string, unknown>);

    if (session.sessionId && session.route) {
        const hbRoute = session.route;
        session.heartbeat = window.setInterval(() => {
            void postWmaJson(hbRoute.heartbeatUrl, hbRoute.heartbeatHeaders, {
                session_id: session.sessionId,
            }).catch(() => undefined);
        }, 5000);
    }
    session.pingTimer = window.setInterval(() => {
        dcSend(session, { type: 'ping', ts: Date.now() });
    }, 10000);

    session.onUpdate();
    emit();
    return session;
}
