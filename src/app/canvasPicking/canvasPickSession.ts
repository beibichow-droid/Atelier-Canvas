export type ReferencePickMode = 'default' | 'oref' | 'sref';
export type StoryboardPick = { boardNodeId: string; shotId: string; pickKind: 'ref' | 'startFrame' | 'endFrame' };
export type CanvasPick = { kind: 'reference'; targetId: string; inputType: ReferencePickMode } | { kind: 'storyboard'; target: StoryboardPick };

/** 临时交互会话，不持有文档。发布时同步更新事件入口，连续事件无需等待 React 提交。 */
export function createCanvasPickSession() {
    let snapshot: CanvasPick | null = null;
    const listeners = new Set<() => void>();
    const compactTargetRef = { current: null as string | null };
    const storyboardTargetRef = { current: null as StoryboardPick | null };
    const inputTypeRef = { current: 'default' as ReferencePickMode };
    const publish = (next: CanvasPick | null) => {
        if (snapshot === next) return;
        snapshot = next;
        compactTargetRef.current = next?.kind === 'reference' ? next.targetId : null;
        storyboardTargetRef.current = next?.kind === 'storyboard' ? next.target : null;
        inputTypeRef.current = next?.kind === 'reference' ? next.inputType : 'default';
        listeners.forEach(listener => listener());
    };
    return {
        getSnapshot: () => snapshot,
        subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
        compactTargetRef, storyboardTargetRef, inputTypeRef,
        startReference(targetId: string, inputType: ReferencePickMode = 'default') {
            if (snapshot?.kind === 'reference' && snapshot.targetId === targetId && snapshot.inputType === inputType) return;
            publish({ kind: 'reference', targetId, inputType });
        },
        startStoryboard(target: StoryboardPick) { publish({ kind: 'storyboard', target }); },
        cancel() { publish(null); },
        cancelReference() { if (snapshot?.kind === 'reference') publish(null); },
        cancelStoryboard() { if (snapshot?.kind === 'storyboard') publish(null); },
        consume(expected: CanvasPick) { if (snapshot !== expected) return false; publish(null); return true; },
    };
}
export type CanvasPickSession = ReturnType<typeof createCanvasPickSession>;

