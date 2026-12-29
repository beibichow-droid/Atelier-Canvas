import { describe, expect, it, vi } from 'vitest';
import { CANVAS_AGENT_ACTION_EVENT, subscribeCanvasAgentActions } from '../canvasAgent/canvasAgentActionSubscription';
import type { CanvasAgentAction } from '../canvasAgent/canvasAgentActionRuntime';

const action: CanvasAgentAction = { action: 'select_node', payload: { nodeId: 'a' } };
const dispatch = (target: EventTarget) => target.dispatchEvent(new CustomEvent(CANVAS_AGENT_ACTION_EVENT, { detail: action }));
const settle = async () => { await Promise.resolve(); await Promise.resolve(); };

describe('canvas command subscriptions', () => {
    it('executes synchronously up to the first await and removes the DOM listener exactly once', () => {
        const target = new EventTarget();
        const execute = vi.fn(async () => {});
        const remove = vi.spyOn(target, 'removeEventListener');
        const dispose = subscribeCanvasAgentActions({ target, execute, onActionError: vi.fn() });
        dispatch(target);
        expect(execute).toHaveBeenCalledOnce();
        dispose(); dispose(); dispatch(target);
        expect(execute).toHaveBeenCalledOnce();
        expect(remove).toHaveBeenCalledOnce();
    });
    it.each(['sync', 'async'])('reports %s execution failures without unhandled rejections', async (kind) => {
        const target = new EventTarget();
        const error = new Error('invalid action');
        const onActionError = vi.fn();
        const execute = vi.fn(() => { if (kind === 'sync') throw error; return Promise.reject(error); });
        const dispose = subscribeCanvasAgentActions({ target, execute, onActionError });
        dispatch(target);
        await settle();
        expect(onActionError).toHaveBeenCalledWith(error);
        dispose();
    });
    it('disposes late native registration and rejects callbacks from the disposed lifetime', async () => {
        const target = new EventTarget();
        const execute = vi.fn(async () => {});
        let receive!: (action: CanvasAgentAction) => void;
        let finish!: (dispose: () => void) => void;
        const unlisten = vi.fn();
        const dispose = subscribeCanvasAgentActions({
            target, execute, onActionError: vi.fn(),
            subscribeNative: (callback) => { receive = callback; return new Promise((resolve) => { finish = resolve; }); },
        });
        dispose(); finish(unlisten); await settle();
        receive(action); dispatch(target);
        expect(unlisten).toHaveBeenCalledOnce();
        expect(execute).not.toHaveBeenCalled();
    });
    it('keeps the DOM transport working if native registration fails', async () => {
        const target = new EventTarget();
        const error = new Error('native unavailable');
        const execute = vi.fn(async () => {});
        const onActionError = vi.fn();
        const dispose = subscribeCanvasAgentActions({
            target, execute, onActionError, subscribeNative: async () => { throw error; },
        });
        await settle(); dispatch(target);
        expect(onActionError).toHaveBeenCalledWith(error);
        expect(execute).toHaveBeenCalledOnce();
        dispose();
    });
    it('supports cleanup/remount without duplicate native or DOM deliveries', async () => {
        const target = new EventTarget();
        const execute = vi.fn(async () => {});
        const unlisten = vi.fn();
        const subscribeNative = vi.fn(async () => unlisten);
        const runtime = { target, execute, subscribeNative, onActionError: vi.fn() };
        const first = subscribeCanvasAgentActions(runtime);
        await settle(); first();
        const second = subscribeCanvasAgentActions(runtime);
        await settle(); dispatch(target); second();
        expect(execute).toHaveBeenCalledOnce();
        expect(unlisten).toHaveBeenCalledTimes(2);
    });
});
