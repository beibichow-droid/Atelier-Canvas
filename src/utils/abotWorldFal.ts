/**
 * Abot World 0（Fal WMA WebRTC → alibaba/abot-world-0）
 * 复用画布里已有的 WMA 信令，不走 fal.run / Queue。
 */

import {
    extractWmaErrorMessage,
    friendlyWmaAuthError,
    getWmaSignalingRoutes,
    isFalNativeApiKey,
    postWmaJson,
    waitIceGatheringComplete,
    WMA_GATEWAY_UNAVAILABLE_MSG,
    type WmaSignalingRoute,
} from './minimaxH3MaxDirectorFal';

export const ABOT_WORLD_FAL_MODEL_ID = 'abot-world-0-fal';
export const ABOT_WORLD_FAL_APP_ID = 'alibaba/abot-world-0';
export const ABOT_WORLD_NODE_TYPE = 'world-3d';
export const ABOT_WORLD_PROVIDER = 'Abot World - Fal';

export const ABOT_COMMANDS = [
    'forward',
    'left',
    'backward',
    'right',
    'look_up',
    'look_left',
    'look_down',
    'look_right',
] as const;

export type AbotCommand = (typeof ABOT_COMMANDS)[number];

const COMMAND_SET = new Set<string>(ABOT_COMMANDS);
const COMMAND_CONFLICTS: readonly (readonly [AbotCommand, AbotCommand])[] = [
    ['forward', 'backward'],
    ['left', 'right'],
    ['look_up', 'look_down'],
    ['look_left', 'look_right'],
];

export type AbotWorldStatus = 'idle' | 'connecting' | 'live' | 'stopping' | 'error';

export type AbotWorldSetup = {
    prompt?: string | null;
    imageUrl?: string | null;
    preset?: string | null;
};

export type AbotWorldPreset = { name: string; prompt: string };

export type AbotWorldSession = {
    nodeId: string;
    status: AbotWorldStatus;
    stream: MediaStream | null;
    hasFrame: boolean;
    errorMsg: string;
    presets: AbotWorldPreset[];
    defaultPrompt: string;
    updateBusy: boolean;
    sendCommands: (active: string[], activated: string[]) => boolean;
    sendPrompt: (prompt: string) => boolean;
    resetWorld: (setup: AbotWorldSetup) => boolean;
    noteFrame: () => void;
    stop: () => Promise<void>;
};

export function isAbotWorldModel(modelId: string | undefined | null): boolean {
    return String(modelId || '').trim() === ABOT_WORLD_FAL_MODEL_ID;
}

export function isPublicAbotImageUrl(url: string): boolean {
    const value = String(url || '').trim();
    if (!/^https?:\/\//i.test(value) || value.length > 4096) return false;
    return !/localhost|127\.0\.0\.1|asset\.localhost/i.test(value);
}

function cleanCommands(list: string[], limit: number): AbotCommand[] {
    const out: AbotCommand[] = [];
    for (const item of list) {
        if (!COMMAND_SET.has(item) || out.includes(item as AbotCommand)) continue;
        out.push(item as AbotCommand);
        if (out.length >= limit) break;
    }
    return out;
}

export function normalizeAbotCommands(active: string[], activated: string[]): {
    active: AbotCommand[];
    activated: AbotCommand[];
} {
    const activatedClean = cleanCommands(activated, 8);
    let activeClean = cleanCommands(active, 8);
    for (const [a, b] of COMMAND_CONFLICTS) {
        if (!activeClean.includes(a) || !activeClean.includes(b)) continue;
        const drop = activatedClean.includes(a) ? b : a;
        activeClean = activeClean.filter((item) => item !== drop);
    }
    return { active: activeClean, activated: activatedClean };
}

export function buildAbotCommandMessage(active: string[], activated: string[]) {
    const commands = normalizeAbotCommands(active, activated);
    return { type: 'commands' as const, active: commands.active, activated: commands.activated };
}

export function buildAbotWorldSetupMessage(type: 'configure' | 'reset', setup: AbotWorldSetup) {
    const message: { type: 'configure' | 'reset'; prompt?: string; image_url?: string; preset?: string } = { type };
    const prompt = String(setup.prompt || '').trim().slice(0, 2000);
    const imageUrl = String(setup.imageUrl || '').trim().slice(0, 4096);
    const preset = String(setup.preset || '').trim().slice(0, 100);
    if (prompt) message.prompt = prompt;
    if (imageUrl) message.image_url = imageUrl;
    if (preset) message.preset = preset;
    return message;
}

export function abotWorldSetupIsEmpty(message: { prompt?: string; image_url?: string; preset?: string }): boolean {
    return !message.prompt && !message.image_url && !message.preset;
}

export function buildAbotPromptMessage(prompt: string): { type: 'prompt'; prompt: string } | null {
    const text = String(prompt || '').trim().slice(0, 2000);
    if (!text) return null;
    return { type: 'prompt', prompt: text };
}

export async function resolveAbotWorldImageUrl(raw: string): Promise<string | null> {
    const source = String(raw || '').trim();
    if (!source) return null;
    const { resolveGptImage2FalImageUrls } = await import('./gptImage2Fal');
    const [resolved] = await resolveGptImage2FalImageUrls([source]);
    const url = String(resolved || '').trim();
    if (!url) return null;
    if (isPublicAbotImageUrl(url)) return url;
    const blob = await (await fetch(url)).blob();
    if (!blob.size) throw new Error('起始图片读取失败');
    const { uploadFileToGlobalMaterialImagesOss } = await import('./mediaHostingOss');
    const hosted = await uploadFileToGlobalMaterialImagesOss(
        new File([blob], `abot-world-${Date.now()}.png`, { type: blob.type || 'image/png' }),
    );
    if (!isPublicAbotImageUrl(hosted)) throw new Error('起始图片地址不可用');
    return hosted;
}

function logWorldTask(level: 'info' | 'warn' | 'error', title: string, detail: Record<string, unknown>): void {
    const line = `[3D世界] ${title}`;
    if (level === 'error') console.error(line, detail);
    else if (level === 'warn') console.warn(line, detail);
    else console.info(line, detail);
}

function worldGatewayError(raw: string): string {
    const msg = friendlyWmaAuthError(raw);
    if (msg === WMA_GATEWAY_UNAVAILABLE_MSG) {
        return '3D世界当前不可用：网关没有转发 Fal 的实时通道。请确认 Fal 密钥，或改用支持 WMA 的地址。';
    }
    return msg;
}

type SessionInternal = AbotWorldSession & {
    pc: RTCPeerConnection;
    dc: RTCDataChannel | null;
    route: WmaSignalingRoute | null;
    sessionId: string;
    heartbeat: number | null;
    pingTimer: number | null;
    gateTimer: number | null;
    gate: 'configure' | 'prompt' | 'reset' | null;
    pending: string[];
    closed: boolean;
    onUpdate: () => void;
};

const sessions = new Map<string, SessionInternal>();
const listeners = new Set<() => void>();
let epoch = 0;

function emit(): void {
    epoch += 1;
    for (const listener of listeners) listener();
}

export function getAbotWorldEpoch(): number {
    return epoch;
}

export function subscribeAbotWorldSessions(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function getAbotWorldSession(nodeId: string): AbotWorldSession | null {
    return sessions.get(nodeId) ?? null;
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

function clearGate(session: SessionInternal): void {
    session.gate = null;
    session.updateBusy = false;
    if (session.gateTimer != null) {
        window.clearTimeout(session.gateTimer);
        session.gateTimer = null;
    }
}

function armGate(session: SessionInternal, kind: 'configure' | 'prompt' | 'reset'): void {
    session.gate = kind;
    session.updateBusy = true;
    if (session.gateTimer != null) window.clearTimeout(session.gateTimer);
    // ponytail: one in-flight world update; 20s unlock if the ack never arrives
    session.gateTimer = window.setTimeout(() => {
        if (session.closed || session.gate !== kind) return;
        clearGate(session);
        session.errorMsg = '世界更新超时，可以再试一次';
        session.onUpdate();
        emit();
    }, 20000);
}

function readPresets(value: unknown): AbotWorldPreset[] {
    if (!Array.isArray(value)) return [];
    const presets: AbotWorldPreset[] = [];
    for (const item of value) {
        if (!item || typeof item !== 'object') continue;
        const name = String((item as { name?: unknown }).name || '').trim();
        if (!name) continue;
        presets.push({ name, prompt: String((item as { prompt?: unknown }).prompt || '') });
    }
    return presets;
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
        let msg: Record<string, unknown> = {};
        try {
            msg = JSON.parse(raw) as Record<string, unknown>;
        } catch {
            return;
        }
        const type = String(msg.type || '');
        if (type === 'configured' || type === 'prompt_applied' || type === 'reset_applied') {
            clearGate(session);
            session.errorMsg = '';
            if (session.status === 'connecting') session.status = 'live';
            session.onUpdate();
            emit();
        } else if (type === 'session_info') {
            session.presets = readPresets(msg.presets);
            session.defaultPrompt = String(msg.default_prompt || '');
            if (session.status === 'connecting') session.status = 'live';
            session.onUpdate();
            emit();
        } else if (type === 'error') {
            clearGate(session);
            session.errorMsg = String(msg.error || '世界更新失败');
            session.onUpdate();
            emit();
        } else if (type === 'stream_exhausted') {
            session.errorMsg = '世界画面已结束，请重新开始';
            void closeInternal(session, false);
        }
    };
}

async function closeInternal(session: SessionInternal, sendStop: boolean): Promise<void> {
    if (session.closed) {
        if (sendStop) {
            session.status = 'idle';
            session.errorMsg = '';
            sessions.delete(session.nodeId);
            session.onUpdate();
            emit();
        }
        return;
    }
    session.closed = true;
    session.status = 'stopping';
    clearGate(session);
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
        session.pc.getReceivers().forEach((receiver) => receiver.track?.stop());
        session.pc.close();
    } catch {
        /* ignore */
    }
    session.stream = null;
    session.hasFrame = false;
    if (sendStop) {
        session.status = 'idle';
        session.errorMsg = '';
        sessions.delete(session.nodeId);
    } else {
        session.status = 'error';
        if (!session.errorMsg) session.errorMsg = '3D世界已断开';
    }
    session.onUpdate();
    emit();
}

export async function stopAbotWorldSession(nodeId: string): Promise<void> {
    const session = sessions.get(nodeId);
    if (!session) return;
    await closeInternal(session, true);
}

export async function startAbotWorldSession(params: {
    nodeId: string;
    apiKey: string;
    baseUrl: string;
    setup?: AbotWorldSetup | null;
    onUpdate?: () => void;
}): Promise<AbotWorldSession> {
    const existing = sessions.get(params.nodeId);
    if (existing && !existing.closed && (existing.status === 'live' || existing.status === 'connecting')) {
        return existing;
    }
    if (existing) {
        sessions.delete(existing.nodeId);
        if (!existing.closed) await closeInternal(existing, true);
    }

    const pc = new RTCPeerConnection({
        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    });
    pc.addTransceiver('video', { direction: 'recvonly' });

    const session: SessionInternal = {
        nodeId: params.nodeId,
        status: 'connecting',
        stream: null,
        hasFrame: false,
        errorMsg: '',
        presets: [],
        defaultPrompt: '',
        updateBusy: false,
        pc,
        dc: null,
        route: null,
        sessionId: '',
        heartbeat: null,
        pingTimer: null,
        gateTimer: null,
        gate: null,
        pending: [],
        closed: false,
        onUpdate: params.onUpdate || (() => undefined),
        sendCommands: (active, activated) => {
            if (session.status !== 'live' || !session.hasFrame || session.closed) return false;
            return dcSend(session, buildAbotCommandMessage(active, activated));
        },
        sendPrompt: (prompt) => {
            if (session.status !== 'live' || session.gate || session.closed) return false;
            const message = buildAbotPromptMessage(prompt);
            if (!message) return false;
            logWorldTask('info', '发送世界描述', { nodeId: params.nodeId, prompt: message.prompt });
            armGate(session, 'prompt');
            dcSend(session, message);
            session.onUpdate();
            emit();
            return true;
        },
        resetWorld: (setup) => {
            if (session.status !== 'live' || session.gate || session.closed) return false;
            const message = buildAbotWorldSetupMessage('reset', setup);
            logWorldTask('info', '重开世界', {
                nodeId: params.nodeId,
                prompt: message.prompt || '',
                hasImage: Boolean(message.image_url),
                preset: message.preset || '',
            });
            armGate(session, 'reset');
            dcSend(session, message);
            session.onUpdate();
            emit();
            return true;
        },
        noteFrame: () => {
            if (session.hasFrame || session.closed) return;
            session.hasFrame = true;
            if (session.status === 'connecting') session.status = 'live';
            session.onUpdate();
            emit();
        },
        stop: () => closeInternal(session, true),
    };

    const clientDc = pc.createDataChannel('wma');
    attachDataChannel(session, clientDc);
    pc.ondatachannel = (ev) => attachDataChannel(session, ev.channel);
    pc.ontrack = (ev) => {
        session.stream = ev.streams[0] || new MediaStream([ev.track]);
        if (session.status === 'connecting') session.status = 'live';
        session.onUpdate();
        emit();
    };
    pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
            session.errorMsg = '3D世界连接中断';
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

    const routes = getWmaSignalingRoutes(params.baseUrl, params.apiKey);
    const requested = params.setup || {};
    logWorldTask('info', '开始连接', {
        nodeId: params.nodeId,
        appId: ABOT_WORLD_FAL_APP_ID,
        baseUrl: params.baseUrl,
        keyKind: isFalNativeApiKey(params.apiKey) ? 'fal' : 'gateway',
        routes: routes.map((route) => route.sessionUrl),
        prompt: String(requested.prompt || '').slice(0, 120),
        hasImage: Boolean(requested.imageUrl),
        preset: requested.preset || '',
    });
    let lastErr = routes.length === 0 ? WMA_GATEWAY_UNAVAILABLE_MSG : '无法连接 3D世界';
    let chosen: { route: WmaSignalingRoute; json: Record<string, unknown> } | null = null;
    for (const route of routes) {
        try {
            const result = await postWmaJson(route.sessionUrl, route.sessionHeaders, {
                app_id: ABOT_WORLD_FAL_APP_ID,
                sdp: local.sdp,
                type: local.type,
            });
            const attempt = {
                url: route.sessionUrl,
                status: result.status,
                hasAnswer: typeof result.json.sdp === 'string' && Boolean(result.json.sdp.trim()),
                sessionId: String(result.json.session_id || ''),
                error: result.ok ? '' : extractWmaErrorMessage(result.json, result.text, result.status),
            };
            if (result.ok && attempt.hasAnswer) {
                logWorldTask('info', '信令成功', attempt);
                chosen = { route, json: result.json };
                break;
            }
            lastErr = attempt.error || lastErr;
            logWorldTask('warn', '信令失败', attempt);
        } catch (error) {
            lastErr = error instanceof Error ? error.message : String(error);
            logWorldTask('warn', '信令失败', { url: route.sessionUrl, error: lastErr });
        }
    }
    if (!chosen) {
        const err = worldGatewayError(lastErr);
        logWorldTask('error', '连接失败', {
            nodeId: params.nodeId,
            message: err,
            raw: lastErr,
            routes: routes.map((route) => route.sessionUrl),
        });
        session.errorMsg = err;
        session.onUpdate();
        emit();
        await closeInternal(session, false);
        throw new Error(err);
    }

    session.route = chosen.route;
    session.sessionId = String(chosen.json.session_id || '');
    logWorldTask('info', '会话已建立', {
        nodeId: params.nodeId,
        sessionId: session.sessionId,
        url: chosen.route.sessionUrl,
    });
    await pc.setRemoteDescription(
        new RTCSessionDescription({
            sdp: String(chosen.json.sdp),
            type: (chosen.json.type as RTCSdpType) || 'answer',
        }),
    );

    const setup = buildAbotWorldSetupMessage('configure', params.setup || {});
    if (!abotWorldSetupIsEmpty(setup)) {
        armGate(session, 'configure');
        dcSend(session, setup);
    }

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
