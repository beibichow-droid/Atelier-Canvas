import type { FocusEditAnalysis } from '../../types/focusEdit';
type State = { targetId: string | null; activeSourceId: string | null; analyzingId: string | null; analyses: Record<string, FocusEditAnalysis[]> };
const empty = (targetId: string | null = null): State => ({ targetId, activeSourceId: null, analyzingId: null, analyses: {} });

/** 临时编辑状态与任务身份；不拥有画布文档或网络连接。 */
export function createFocusEditSession() {
    let state = empty(), epoch = {}, work = {}, recognition: object | null = null;
    const marks = new Map<string, object>(), listeners = new Set<() => void>();
    const publish = (next: State) => { state = next; listeners.forEach(listener => listener()); };
    const capture = () => {
        const origin = epoch, pending = work, targetId = state.targetId;
        return { targetId, isCurrent: () => !!targetId && epoch === origin && work === pending && state.targetId === targetId };
    };
    const cancelPending = () => { work = {}; recognition = null; marks.clear(); if (state.analyzingId) publish({ ...state, analyzingId: null }); };
    const reset = (targetId: string | null) => { epoch = {}; work = {}; recognition = null; marks.clear(); publish(empty(targetId)); };
    const find = (sourceId: string, markId: string) => state.analyses[sourceId]?.find(item => item._markId === markId);
    return {
        getSnapshot: () => state,
        subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
        capture, cancelPending, find,
        dismiss: () => reset(null),
        toggle: (targetId: string) => reset(state.targetId === targetId ? null : targetId),
        selectSource(sourceId: string) {
            if (state.activeSourceId !== sourceId) cancelPending();
            publish({ ...state, activeSourceId: sourceId });
        },
        beginRecognition(sourceId: string) {
            if (!state.targetId || recognition) return null;
            const token = {}, scope = capture(); recognition = token;
            publish({ ...state, analyzingId: sourceId });
            return { ...scope, isCurrent: () => scope.isCurrent() && recognition === token,
                finish() { if (recognition === token) { recognition = null; publish({ ...state, analyzingId: null }); } } };
        },
        beginMark(sourceId: string, markId: string) {
            const key = JSON.stringify([sourceId, markId]), token = {}, scope = capture();
            marks.set(key, token);
            return { ...scope, isCurrent: () => scope.isCurrent() && marks.get(key) === token && !!find(sourceId, markId) };
        },
        put(sourceId: string, analysis: FocusEditAnalysis) {
            const list = state.analyses[sourceId] || [];
            publish({ ...state, analyses: { ...state.analyses, [sourceId]: list.some(item => item._markId === analysis._markId)
                ? list.map(item => item._markId === analysis._markId ? analysis : item) : [...list, analysis] } });
        },
        remove(sourceId: string, markId: string) {
            marks.delete(JSON.stringify([sourceId, markId]));
            publish({ ...state, analyses: { ...state.analyses, [sourceId]: (state.analyses[sourceId] || []).filter(item => item._markId !== markId) } });
        },
        prune(sourceIds: ReadonlySet<string>) {
            const analyses = Object.fromEntries(Object.entries(state.analyses).filter(([id]) => sourceIds.has(id)));
            const activeSourceId = state.activeSourceId && sourceIds.has(state.activeSourceId) ? state.activeSourceId : null;
            if (state.analyzingId && !sourceIds.has(state.analyzingId)) cancelPending();
            if (activeSourceId !== state.activeSourceId || Object.keys(analyses).length !== Object.keys(state.analyses).length)
                publish({ ...state, analyses, activeSourceId });
        },
    };
}
export type FocusEditSession = ReturnType<typeof createFocusEditSession>;

