import { afterEach, expect, it, vi } from 'vitest';
import {
    buildMiniMaxH3MaxDirectorConfigure,
    getH3MaxDirectorSession,
    startH3MaxDirectorSession,
    stopH3MaxDirectorSession,
} from '../minimaxH3MaxDirectorFal';
import { fetchWithTauriProxy } from '../tauriProxy';

vi.mock('../tauriProxy', () => ({ fetchWithTauriProxy: vi.fn() }));

class TestMediaStream {
    constructor(private tracks: MediaStreamTrack[] = []) {}
    getTracks() { return [...this.tracks]; }
    addTrack(track: MediaStreamTrack) { this.tracks.push(track); }
}

class TestPeerConnection {
    iceGatheringState = 'complete';
    localDescription = { type: 'offer', sdp: 'test-offer' };
    ontrack: ((event: { track: MediaStreamTrack; streams: MediaStream[] }) => void) | null = null;
    addTransceiver = vi.fn();
    createDataChannel = () => ({ readyState: 'open', send: vi.fn(), close: vi.fn() });
    createOffer = async () => this.localDescription;
    setLocalDescription = async () => {};
    setRemoteDescription = async () => {};
    getReceivers = () => [];
    close = vi.fn();
}

afterEach(async () => {
    await stopH3MaxDirectorSession('h3-tracks');
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

it.each([['video', 'audio'], ['audio', 'video']])(
    'keeps %s and %s tracks together in one live preview stream',
    async (firstKind, secondKind) => {
        vi.useFakeTimers();
        const pc = new TestPeerConnection();
        vi.stubGlobal('window', globalThis);
        vi.stubGlobal('RTCPeerConnection', function () { return pc; });
        vi.stubGlobal('RTCSessionDescription', function (value: unknown) { return value; });
        vi.stubGlobal('MediaStream', TestMediaStream);
        vi.mocked(fetchWithTauriProxy).mockImplementation(async () => new Response(JSON.stringify({ sdp: 'test-answer' })));

        const session = await startH3MaxDirectorSession({
            nodeId: 'h3-tracks',
            apiKey: 'sk-test',
            baseUrl: 'https://gateway.invalid',
            configure: buildMiniMaxH3MaxDirectorConfigure({ prompt: 'A city walk', promptVersion: 1 }),
        });
        const first = { kind: firstKind, id: firstKind } as MediaStreamTrack;
        const second = { kind: secondKind, id: secondKind } as MediaStreamTrack;
        pc.ontrack!({ track: first, streams: [] });
        const previewStream = session.stream;
        pc.ontrack!({ track: second, streams: [] });

        expect(session.stream?.getTracks()).toEqual([first, second]);
        expect(session.stream).toBe(previewStream);
        expect(session.status).toBe('live');
        pc.ontrack!({ track: second, streams: [] });
        expect(session.stream?.getTracks()).toHaveLength(2);

        await session.stop();
        expect(getH3MaxDirectorSession('h3-tracks')).toBeNull();
        expect(session.stream).toBeNull();
        expect(pc.close).toHaveBeenCalledOnce();
        expect(vi.getTimerCount()).toBe(0);
    },
);
