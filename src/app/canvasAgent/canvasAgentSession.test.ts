import { expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    createCanvasAgentSession,
    syncCanvasAgentCapabilityCatalog,
    toCanvasAgentChatHookBindings,
} from './canvasAgentSession';
import { collectCanvasAgentCreativeOutputSignature, collectSubmittedCreativeGenerationIds } from './useChatAgentCreativeProjectSync';
import type { CanvasNode } from '../../types';

it('starts with empty dispatch and created-gen sets, and no generate()', () => {
    const session = createCanvasAgentSession();
    expect(session.dispatchRef.current.size).toBe(0);
    expect(session.chat.createdNodeIdsRef.current.size).toBe(0);
    expect(session.chat.forceNewRef.current).toBe(false);
    expect(session.session.redesignGateRef.current).toBe(false);
    expect(session.session.createdNodeIdsRef).toBe(session.chat.createdNodeIdsRef);
    expect(session.session.forceNewRef).toBe(session.chat.forceNewRef);
    expect('generate' in session).toBe(false);
    expect('setNodes' in session).toBe(false);
});

it('aliases chat hook bindings without leaking generate or document writes', () => {
    const session = createCanvasAgentSession();
    const chat = toCanvasAgentChatHookBindings(session);
    expect(chat.canvasChatAgentBridgeRef).toBe(session.chat.bridgeRef);
    expect(chat.chatAgentSessionCreatedGenNodeIdsRef).toBe(session.chat.createdNodeIdsRef);
    expect(chat.chatAgentForceNewGenImageRef).toBe(session.chat.forceNewRef);
    expect('generate' in chat).toBe(false);
    expect('canvasProjectIdRef' in chat).toBe(false);
    expect('setNodes' in chat).toBe(false);
});

it('syncs platform groups onto the same session refs', () => {
    const session = createCanvasAgentSession();
    const empty = session.session.platformGroupsRef.current;
    const next = syncCanvasAgentCapabilityCatalog(session, [], null);
    expect(session.session.platformGroupsRef.current).toBe(next);
    expect(session.capabilitiesRef.current.platformGroups).toBe(next);
    expect(next.settingsKey).toBe(empty.settingsKey);
    expect('generate' in session.capabilitiesRef.current).toBe(false);
});

it('creative output signature only tracks gen-image/video identity', () => {
    const nodes = [
        { id: 'a', type: 'gen-image', isGenerating: true, content: 'hello-world-long-content' },
        { id: 'b', type: 'text', isGenerating: false, content: 'ignore' },
        { id: 'c', type: 'gen-video', isGenerating: false, content: 'vid' },
    ] as CanvasNode[];
    expect(collectCanvasAgentCreativeOutputSignature(nodes)).toBe(
        `a:1:1:${'hello-world-long-content'.slice(0, 24)}|c:1:0:vid`,
    );
    expect(collectCanvasAgentCreativeOutputSignature([])).toBe('');
});

it('submitted creative ids include live generating nodes and task ids', () => {
    const nodes = [
        { id: 'live', type: 'gen-image', isGenerating: true },
        { id: 'idle', type: 'gen-image', isGenerating: false },
    ] as CanvasNode[];
    const submitted = collectSubmittedCreativeGenerationIds(nodes, [['task-1'], ['live', 'task-2']]);
    expect([...submitted].sort()).toEqual(['live', 'task-1', 'task-2']);
});

it('capability sync does not invent a generate dispatcher', () => {
    const add = vi.fn();
    const session = createCanvasAgentSession();
    session.dispatchRef.current.add = add;
    syncCanvasAgentCapabilityCatalog(session, [], null);
    expect(add).not.toHaveBeenCalled();
});

it('App owns project id and wires the agent session instead of inline refs', () => {
    const source = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
    expect(source).toContain('useCanvasAgentSession');
    expect(source).toContain('toCanvasAgentChatHookBindings');
    expect(source).toContain('useChatAgentCreativeProjectSync');
    expect(source).toContain('const currentProjectIdRef = useRef<string | null>(null);');
    expect(source).not.toMatch(/const canvasChatAgentBridgeRef = useRef/);
    expect(source).not.toMatch(/const canvasAgentGenerationDispatchRef = useRef/);
    expect(source).not.toMatch(/const platformGroupsCatalogRef = useRef/);
    expect(source).not.toMatch(/const canvasAgentCapabilitiesRef = useRef/);
    expect(source).not.toContain('syncCreativeProjectWithCanvas(');
});
