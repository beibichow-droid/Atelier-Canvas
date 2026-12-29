import type { SetStateAction } from 'react';
import type { CanvasNode, HistoryItem, Connection } from '../../../types';
import type { NodeCommandPorts } from '../nodeCommandPorts';
import { createGenerationDocumentSession } from '../../generation/generationDocumentSession';
import { createNodePatchQueue } from '../createNodePatchQueue';
import { createNodeDeletionCommands } from '../createNodeDeletionCommands';

export const node = (id: string, updates: Partial<CanvasNode> = {}): CanvasNode =>
    ({ id, type: 'gen-image', x: 0, y: 0, width: 200, height: 180, content: '', ...updates });
export const historyItem = (id: string, sourceNodeId: string, remoteTaskId = ''): HistoryItem =>
    ({ id, sourceNodeId, remoteTaskId, type: 'image', url: '', time: '', status: 'generating', progress: 0, modelName: 'test' });
export function commandFixture() {
    let active = true, deferred = false, writes = 0;
    const callbacks = new Map<number, () => void>(), setters: Array<() => void> = [];
    const nodesRef = { current: [node('a'), node('b'), node('c')] };
    const historyRef = { current: [] as HistoryItem[] };
    const connections = { current: [{ id: 'ab', from: 'a', to: 'b' }, { id: 'bc', from: 'b', to: 'c' }] as Connection[] };
    const selection = { current: 'a' as string | null }, selections = { current: new Set(['a', 'b']) };
    const polls: Array<{ nodeId?: string; taskId?: string }> = [], cancelled: string[] = [], errors: string[] = [];
    const visual: Array<[string, boolean]> = [], progress: Array<[string, number]> = [], owned = new Set<string>();
    const cleanups: Array<{ deleted: CanvasNode[]; current: () => CanvasNode[] | null }> = [];
    const saves: Array<() => HistoryItem[]> = [];
    const setter = <T>(ref: { current: T }) => (update: SetStateAction<T>) => {
        const run = () => {
            if (typeof update === 'function') {
                // Simulate React updater replay against the SAME previous snapshot.
                const calculate = update as (previous: T) => T;
                calculate(ref.current);
                ref.current = calculate(ref.current);
            } else ref.current = update;
        };
        if (deferred) setters.push(run); else run();
    };
    const document = createGenerationDocumentSession(); document.replace('p', false);
    let timer = 0;
    const ports: NodeCommandPorts = {
        document, nodesRef, historyRef,
        setNodes: update => { writes++; setter(nodesRef)(update); },
        setConnections: setter(connections), setHistory: setter(historyRef),
        setSelectedNodeId: setter(selection), setSelectedNodeIds: setter(selections),
        io: {
            schedule: callback => { callbacks.set(++timer, callback); return timer; },
            cancel: id => { callbacks.delete(id); },
            commitSync: callback => { callback(); while (setters.length) setters.shift()!(); },
            generating: (id, value) => { visual.push([id, value]); }, progress: (id, value) => { progress.push([id, value]); },
            runtimeOwned: id => owned.has(id), cancelDeferred: id => { cancelled.push(id); },
            cancelPolling: detail => { polls.push(detail); },
            preserveHistory: (_deleted, _all, history) => history,
            persistHistory: async latest => { saves.push(latest); },
            cleanup: async (deleted, current) => { cleanups.push({ deleted, current }); },
            report: message => { errors.push(message); },
        },
    };
    const queue = createNodePatchQueue(() => ports); queue.activate();
    const off = document.subscribe(queue.clear);
    const commands = createNodeDeletionCommands(() => ports, queue.cancel, () => active);
    return { ports, queue, commands, nodesRef, historyRef, connections, selection, selections,
        callbacks, polls, cancelled, errors, visual, progress, owned, cleanups, saves,
        get writes() { return writes; },
        defer() { deferred = true; },
        commit() { while (setters.length) setters.shift()!(); },
        frame() { for (const cb of [...callbacks.values()]) cb(); },
        dispose() { active = false; off(); queue.dispose(); },
    };
}

