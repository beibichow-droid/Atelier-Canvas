import { useSyncExternalStore } from 'react';

export type VoiceStatus = 'idle' | 'recording' | 'processing';

export type VoiceSessionState = {
    status: VoiceStatus;
    volume: number;
    analyserNode: AnalyserNode | null;
};

export const IDLE_VOICE_SESSION: VoiceSessionState = {
    status: 'idle',
    volume: 0,
    analyserNode: null,
};

const snapshots = new Map<string, VoiceSessionState>();
const listeners = new Map<string, Set<() => void>>();
const globalListeners = new Set<() => void>();

function emit(nodeId?: string): void {
    if (nodeId) {
        listeners.get(nodeId)?.forEach((fn) => fn());
    }
    globalListeners.forEach((fn) => fn());
}

export function getVoiceSession(nodeId: string): VoiceSessionState {
    return snapshots.get(nodeId) || IDLE_VOICE_SESSION;
}

export function getVoiceStatus(nodeId: string): VoiceStatus {
    return getVoiceSession(nodeId).status;
}

export function getActiveVoiceNodeId(): string | null {
    for (const [nodeId, session] of snapshots) {
        if (session.status !== 'idle') return nodeId;
    }
    return null;
}

export function setVoiceSession(nodeId: string, patch: Partial<VoiceSessionState>): void {
    const prev = snapshots.get(nodeId) || IDLE_VOICE_SESSION;
    const next: VoiceSessionState = {
        status: patch.status ?? prev.status,
        volume: patch.volume ?? prev.volume,
        analyserNode: patch.analyserNode === undefined ? prev.analyserNode : patch.analyserNode,
    };
    if (
        next.status === prev.status &&
        next.volume === prev.volume &&
        next.analyserNode === prev.analyserNode
    ) {
        return;
    }
    if (next.status === 'idle' && next.volume === 0 && !next.analyserNode) {
        snapshots.delete(nodeId);
    } else {
        snapshots.set(nodeId, next);
    }
    emit(nodeId);
}

export function resetVoiceSession(nodeId: string): void {
    if (!snapshots.has(nodeId)) return;
    snapshots.delete(nodeId);
    emit(nodeId);
}

export function subscribeVoice(nodeId: string, listener: () => void): () => void {
    let bucket = listeners.get(nodeId);
    if (!bucket) {
        bucket = new Set();
        listeners.set(nodeId, bucket);
    }
    bucket.add(listener);
    return () => {
        bucket?.delete(listener);
        if (bucket && bucket.size === 0) listeners.delete(nodeId);
    };
}

export function subscribeActiveVoice(listener: () => void): () => void {
    globalListeners.add(listener);
    return () => {
        globalListeners.delete(listener);
    };
}

export function useVoiceSession(nodeId: string): VoiceSessionState {
    return useSyncExternalStore(
        (onStoreChange) => subscribeVoice(nodeId, onStoreChange),
        () => getVoiceSession(nodeId),
        () => IDLE_VOICE_SESSION,
    );
}

export function useActiveVoiceNodeId(): string | null {
    return useSyncExternalStore(
        subscribeActiveVoice,
        getActiveVoiceNodeId,
        () => null,
    );
}
