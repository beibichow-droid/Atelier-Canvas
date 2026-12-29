import type { ProductionJob } from '../../utils/productionJobQueue';
import { mergeChatAgentGenPrefsIntoSettings } from '../../utils/chatAgentGenPrefs';
import type { CanvasGenerationBindings } from './canvasGenerationBindings';

/** Own only queue dispatch markers, not the queue or generated media. */
export function createProductionGenerationDispatch(read: () => CanvasGenerationBindings) {
    const owned = new Map<string, { token: object; count: number }>();
    const reset = () => {
        const b = read();
        for (const [id, entry] of owned) if (entry.token !== b.document.current().token) {
            owned.delete(id); b.dispatchRef.current.delete(id);
        }
    };
    const dispatch = async (job: ProductionJob) => {
        const b = read(), lease = b.document.lease(); lease.assertCurrent();
        if ((job.projectId ?? null) !== lease.projectId) throw new Error('生产任务不属于当前画布项目，未派发生成。');
        const node = b.nodesRef.current.find((item) => item.id === job.nodeId);
        if (!node) throw new Error(`generation dispatch failed, node not found: ${job.nodeId}`);
        const prompt = String(node.prompt || node.settings?.text || '').trim();
        if (node.type !== 'gen-3d' && prompt.length < 8) throw new Error('提示词未就绪，生成请求未发送。');
        if (b.dispatchRef.current.has(node.id) && !owned.has(node.id)) return;
        const previous = owned.get(node.id);
        const entry = previous?.token === lease.token ? previous : { token: lease.token, count: 0 };
        entry.count++; owned.set(node.id, entry); b.dispatchRef.current.add(node.id);
        try {
            b.noteStarted(node.id); b.visual(node.id, true);
            // The generator owns document writes. React may still contain the graph from
            // before this Agent action; never copy that snapshot back onto the live refs.
            const settings = { ...node.settings, _autoCreatedPreviewId: undefined };
            await b.generate({ ...node, settings: job.preserveGenerationSettings
                ? settings : mergeChatAgentGenPrefsIntoSettings(settings, b.preferencesRef.current) });
        } finally {
            entry.count--;
            if (owned.get(node.id) === entry && entry.count === 0) {
                owned.delete(node.id);
                if (lease.isCurrent()) b.dispatchRef.current.delete(node.id);
            }
        }
    };
    return { dispatch, reset };
}
