import type { FocusEditAnalysis, FocusEditLevel } from '../../types/focusEdit';
import { buildMagicItemFromAnalysis } from '../../types/focusEdit';
import { isValidCompactRefCanvasPickSource } from '../../utils/compactRefCanvasPick';
import { applyFocusAnalysis, connectFocusSource, isFocusSourceCurrent, removeFocusAnalysis } from './focusEditDocument';
import type { FocusEditSession } from './focusEditSession';
import type { FocusEditPorts } from './focusEditPorts';

/** 每个 await 及排队 updater 都检查会话；不依赖任务结束时的 React 闭包。 */
export function createFocusEditActions(session: FocusEditSession, latest: () => FocusEditPorts) {
    const targetExists = (targetId: string) => latest().nodes.some(node => node.id === targetId && node.type === 'gen-image');
    const context = (sourceId: string) => {
        const p = latest(), scope = session.capture(), lease = p.document.lease();
        const source = p.nodes.find(node => node.id === sourceId);
        if (!p.active || !scope.targetId || !lease.isCurrent() || !source || !targetExists(scope.targetId)) return null;
        if (!isValidCompactRefCanvasPickSource(source, scope.targetId)) return null;
        return { p, scope, source, targetId: scope.targetId,
            current: () => latest().active && scope.isCurrent() && lease.isCurrent() && targetExists(scope.targetId!)
                && isFocusSourceCurrent(source, latest().nodes) };
    };
    const prepareThumb = async (image: string, analysis: FocusEditAnalysis, io: FocusEditPorts['io']) => {
        try { return await io.crop(image, buildMagicItemFromAnalysis(analysis).box_2d); }
        catch { return image; }
    };
    const publish = (ctx: NonNullable<ReturnType<typeof context>>, analysis: FocusEditAnalysis, thumb: string, replace: boolean) => {
        session.put(ctx.source.id, analysis);
        const current = () => ctx.current() && session.find(ctx.source.id, analysis._markId) === analysis;
        ctx.p.setNodes(previous => current() && isFocusSourceCurrent(ctx.source, previous)
            ? applyFocusAnalysis(previous, ctx.targetId, analysis, thumb, replace) : previous);
        if (!replace) {
            const id = ctx.p.generateId();
            ctx.p.setConnections(previous => current() ? connectFocusSource(previous, ctx.source.id, ctx.targetId, id) : previous);
        }
        if (current()) latest().openPrompt(ctx.targetId, replace ? 'refresh' : 'selection');
    };
    return {
        dismiss: session.dismiss,
        cancelPending: session.cancelPending,
        toggle(targetId: string) {
            const p = latest();
            if (!p.active || !p.document.current().ready || !targetExists(targetId)) return;
            p.cancelPicking(); session.toggle(targetId);
        },
        selectSource(sourceId: string) {
            if (!session.getSnapshot().targetId || !latest().active) return;
            if (!context(sourceId)) { latest().notify('请选择带图片的节点', 'error'); return; }
            session.selectSource(sourceId);
        },
        openTargetPrompt(targetId: string) {
            const p = latest();
            if (p.active && p.document.current().ready && session.getSnapshot().targetId === targetId && targetExists(targetId))
                p.openPrompt(targetId, 'explicit');
        },
        async pointPick(sourceId: string, clickX: number, clickY: number) {
            const ctx = context(sourceId); if (!ctx) return;
            const task = session.beginRecognition(sourceId);
            if (!task) { latest().notify('正在分析中，请稍候', 'error'); return; }
            const current = () => ctx.current() && task.isCurrent();
            try {
                const image = await ctx.p.io.resolveImage(ctx.source, ctx.targetId);
                if (!current()) return;
                if (!image) { latest().notify('该节点暂无法识别，请换一张图片节点', 'error'); return; }
                const analysis = await ctx.p.io.recognize({ imageUrl: image, sourceNodeId: sourceId, clickX, clickY,
                    apiConfigs: ctx.p.apiConfigs, globalApiKey: ctx.p.globalApiKey, modelId: ctx.p.modelId, platformGroup: ctx.p.platformGroup });
                if (!current()) return;
                const thumb = await prepareThumb(image, analysis, ctx.p.io);
                if (!current()) return;
                publish(ctx, analysis, thumb, false);
            } catch (error) {
                if (current()) latest().notify(error instanceof Error ? error.message : '细节分析失败', 'error');
            } finally { task.finish(); }
        },
        async changeLevel(sourceId: string, markId: string, level: FocusEditLevel) {
            const ctx = context(sourceId), analysis = session.find(sourceId, markId);
            if (!ctx || !analysis) return;
            const task = session.beginMark(sourceId, markId);
            const current = () => ctx.current() && task.isCurrent();
            try {
                const image = await ctx.p.io.resolveImage(ctx.source, ctx.targetId);
                if (!current() || !image) return;
                const next = { ...analysis, activeLevel: level };
                const thumb = await prepareThumb(image, next, ctx.p.io);
                if (current()) publish(ctx, next, thumb, true);
            } catch (error) {
                if (current()) latest().notify(error instanceof Error ? error.message : '细节分析失败', 'error');
            }
        },
        remove(sourceId: string, markId: string) {
            const p = latest(), scope = session.capture(), lease = p.document.lease();
            if (!p.active || !scope.targetId || !lease.isCurrent()) return;
            session.remove(sourceId, markId);
            // 删除是已确认的文档命令；退出工具不撤销它，但切项目/卸载仍须作废。
            p.setNodes(previous => latest().active && lease.isCurrent()
                ? removeFocusAnalysis(previous, scope.targetId!, markId) : previous);
        },
    };
}
