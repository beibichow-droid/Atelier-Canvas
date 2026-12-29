import type { CanvasNode } from '../../types';
import { mergeGenerationRunningNode } from './generationNodePatch';
import { createGenerationTerminalNodeQueue, type GenerationTerminalReceipt } from './generationTerminalNodeQueue';
import type { GenerationNodeWriteRuntime, GenerationNodeWrites, GenerationWriteGuard } from './generationNodeWriteTypes';
import { generationNodeIndex, guardGenerationNodeSetter } from './generationNodeWriteTypes';

function mergeRunningPatch(prev: Partial<CanvasNode> | undefined, next: Partial<CanvasNode>): Partial<CanvasNode> {
    if (!prev) return next;
    return prev.settings || next.settings
        ? { ...prev, ...next, settings: { ...prev.settings, ...next.settings } }
        : { ...prev, ...next };
}

/** One write boundary; model functions keep their captured guard when this runtime receives new refs. */
export function createGenerationNodeWriteController(runtime: GenerationNodeWriteRuntime) {
    const terminal = createGenerationTerminalNodeQueue(runtime), running = new Set<string>();
    let known = new Set<string>();
    const sources = new Map<string, object>();
    const targetOwners = new Map<string, object>();
    const runningBatch = new Map<string, { patch: Partial<CanvasNode>; valid: GenerationWriteGuard }>();
    let runningFlushQueued = false;
    const cancel = (id: string, preserveReceipt = false) => {
        runningBatch.delete(id);
        terminal.invalidate(id, preserveReceipt); running.delete(id); sources.delete(id); targetOwners.delete(id);
    };
    const flushRunningBatch = () => {
        runningFlushQueued = false;
        if (runningBatch.size === 0) return;
        const batch = [...runningBatch];
        runningBatch.clear();
        runtime.setNodes((previous) => {
            let next: CanvasNode[] | null = null;
            for (const [nodeId, entry] of batch) {
                if (!entry.valid(next ?? previous)) continue;
                const source = next ?? previous;
                const index = generationNodeIndex(runtime, source, nodeId);
                if (index < 0) continue;
                const node = mergeGenerationRunningNode(source[index], entry.patch, running.has(nodeId));
                if (node === source[index]) continue;
                next ??= previous.slice();
                next[index] = node;
            }
            return next ?? previous;
        });
    };
    const controller = {
        captureSource(id: string, scope: GenerationWriteGuard) {
            // Source ownership survives ordinary updates, but not observed deletion/cancellation.
            // Annotation nodes may start generation before their first React commit.
            let token = sources.get(id);
            if (!token) { token = {}; sources.set(id, token); }
            const origin = token;
            const initiallyPresent = !!runtime.getNode(id);
            return (nodes?: CanvasNode[]) => sources.get(id) === origin && scope(nodes) &&
                (!nodes || !initiallyPresent || generationNodeIndex(runtime, nodes, id) >= 0);
        },
        bind(guard: GenerationWriteGuard, sourceId: string, isLatest: () => boolean = () => true): GenerationNodeWrites {
            const projectId = runtime.projectId?.();
            const scope = controller.captureSource(sourceId, guard), owner = {};
            const targets = new Map<string, GenerationWriteGuard>();
            const targetScope = (id: string, claim = false) => {
                const existing = targets.get(id);
                if (existing) return existing;
                if (claim && scope()) targetOwners.set(id, owner);
                const targetOwner = targetOwners.get(id);
                const identity = controller.captureSource(id, scope);
                const valid: GenerationWriteGuard = (nodes) => identity(nodes) && targetOwners.get(id) === targetOwner;
                targets.set(id, valid);
                return valid;
            };
            targetScope(sourceId, true);
            const updateNode = Object.assign((id: string, patch: Partial<CanvasNode>, accept?: (node: CanvasNode) => boolean) => {
                const asserting = patch.isGenerating === true || patch.settings?.isGenerating === true;
                const finished = patch.isGenerating === false || patch.settings?.isGenerating === false;
                const identity = targetScope(id, asserting);
                if (!identity() || runtime.parked?.(id, projectId ?? null)) {
                    if (isLatest()) runtime.backgroundWrite?.(projectId ?? null, id, patch, accept);
                    return;
                }
                if (asserting) runtime.trackCanvasNode?.(id, true);
                const valid: GenerationWriteGuard = (nodes) => {
                    if (!identity(nodes) || runtime.parked?.(id, projectId ?? null)) return false;
                    if (!accept) return true;
                    const node = nodes ? nodes[generationNodeIndex(runtime, nodes, id)] : runtime.getNode(id);
                    return !!node && accept(node);
                };
                controller.update(id, patch, valid, finished && runtime.backgroundWrite ? (applied, terminalPatch, published) => {
                    if (!isLatest()) return;
                    if (applied) runtime.trackCanvasNode?.(id, false, projectId, published);
                    else runtime.backgroundWrite?.(projectId ?? null, id, terminalPatch, accept);
                } : undefined);
            }, {
                generationProjectId: projectId,
                generationEffect(id: string, effect: () => void) {
                    if (runtime.headless || !targetScope(id)()) return false;
                    effect(); return true;
                },
            });
            return {
                updateNode, isCurrent: scope,
                claimTarget: (id) => { targetScope(id, true); },
                setNodes: guardGenerationNodeSetter(runtime.setNodes, scope),
                guardSetter: (setter) => (action) => {
                    if (!scope()) return;
                    return setter((previous) => !scope() ? previous : typeof action === 'function'
                        ? (action as (value: typeof previous) => typeof previous)(previous) : action);
                },
            };
        },
        update(id: string, patch: Partial<CanvasNode>, scope: GenerationWriteGuard, receive?: GenerationTerminalReceipt) {
            if (!scope()) return;
            const settings = patch.settings, asserting = patch.isGenerating === true || settings?.isGenerating === true;
            const completion = patch.isGenerating === false || settings?.isGenerating === false;
            const progressOnly = patch.isGenerating === undefined && settings != null &&
                Object.keys(settings).length === 1 && 'progress' in settings;
            if (Object.keys(patch).length === 1 && settings && 'progress' in settings) {
                const current = runtime.getNode(id)?.settings ?? {}, progress = Number(settings.progress);
                if (Object.entries(settings).every(([key, value]) => key === 'progress' || Object.is(current[key], value)) &&
                    Number.isFinite(progress) && runtime.progressActive(id)) { runtime.progress(id, progress); return; }
            }
            if (runtime.orphaned(id) && !completion && (asserting || progressOnly)) { running.delete(id); return; }
            if (asserting) { terminal.invalidate(id); running.add(id); runtime.visual(id, true); }
            if (completion) {
                runningBatch.delete(id);
                running.delete(id); runtime.cancelDeferred(id);
                terminal.enqueue(id, patch, scope, receive); runtime.visual(id, false); return;
            }
            const valid = terminal.capture(id, scope);
            const enqueueRunning = () => {
                if (!valid()) return;
                const prev = runningBatch.get(id);
                runningBatch.set(id, { valid, patch: mergeRunningPatch(prev?.patch, patch) });
            };
            const applyImmediate = () => {
                enqueueRunning();
                flushRunningBatch();
            };
            if (runtime.interacting()) {
                runtime.defer(applyImmediate, id);
                return;
            }
            enqueueRunning();
            if (runningFlushQueued) return;
            runningFlushQueued = true;
            runtime.transition(flushRunningBatch);
        },
        cancel: (id: string) => cancel(id),
        observeNodes(nodes: CanvasNode[]) {
            const ids = new Set(nodes.map((node) => node.id));
            for (const id of known) if (!ids.has(id)) cancel(id, true);
            known = ids;
        },
        activate: terminal.activate,
        dispose() {
            runningBatch.clear();
            runningFlushQueued = false;
            terminal.dispose(); running.clear(); known.clear(); sources.clear(); targetOwners.clear();
        },
    };
    return controller;
}
