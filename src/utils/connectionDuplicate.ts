/** 统一 default 口：历史数据可能缺省 inputType，与显式 'default' 视为同口 */
export function normalizeConnectionInputType(inputType?: string | null): string {
    return !inputType || inputType === 'default' ? 'default' : String(inputType);
}

/** 同 from→to、同输入口是否已有连线（防同源重复边导致参考条双缩略图） */
export function hasSamePortConnection(
    connections: Array<{ from: string; to: string; inputType?: string | null }>,
    from: string,
    to: string,
    inputType?: string | null,
): boolean {
    if (!from || !to) return false;
    const port = normalizeConnectionInputType(inputType);
    return connections.some(
        (c) =>
            c.from === from &&
            c.to === to &&
            normalizeConnectionInputType(c.inputType) === port,
    );
}

type ConnLike = { from: string; to: string; inputType?: string | null };

/**
 * 拉线中「已同口连过、无法再叠边」的节点 id。
 * - 从输出拉：已作为本源（或批量全部源）同口下游的目标
 * - 从输入拉：已作为本目标同口上游的源
 */
export function collectDuplicateBlockedNodeIds(opts: {
    connections: ConnLike[];
    connectingSource?: string | null;
    connectingTarget?: string | null;
    connectingInputType?: string | null;
    multiConnectingSourceIds?: string[] | null;
    multiConnectingTargetIds?: string[] | null;
}): Set<string> {
    const blocked = new Set<string>();
    const conns = opts.connections || [];

    const sourceIds =
        opts.multiConnectingSourceIds && opts.multiConnectingSourceIds.length > 0
            ? opts.multiConnectingSourceIds
            : opts.connectingSource
              ? [opts.connectingSource]
              : null;

    if (sourceIds && sourceIds.length > 0) {
        const sourceSet = new Set(sourceIds);
        const targetToSources = new Map<string, Set<string>>();
        for (const c of conns) {
            if (!sourceSet.has(c.from)) continue;
            if (normalizeConnectionInputType(c.inputType) !== 'default') continue;
            let set = targetToSources.get(c.to);
            if (!set) {
                set = new Set();
                targetToSources.set(c.to, set);
            }
            set.add(c.from);
        }
        for (const [to, fromSet] of targetToSources) {
            if (sourceIds.every((id) => fromSet.has(id))) blocked.add(to);
        }
        return blocked;
    }

    const targetIds =
        opts.multiConnectingTargetIds && opts.multiConnectingTargetIds.length > 0
            ? opts.multiConnectingTargetIds
            : opts.connectingTarget
              ? [opts.connectingTarget]
              : null;

    if (targetIds && targetIds.length > 0) {
        const targetSet = new Set(targetIds);
        const port = normalizeConnectionInputType(opts.connectingInputType);
        const sourceToTargets = new Map<string, Set<string>>();
        for (const c of conns) {
            if (!targetSet.has(c.to)) continue;
            if (normalizeConnectionInputType(c.inputType) !== port) continue;
            let set = sourceToTargets.get(c.from);
            if (!set) {
                set = new Set();
                sourceToTargets.set(c.from, set);
            }
            set.add(c.to);
        }
        for (const [from, toSet] of sourceToTargets) {
            if (targetIds.every((id) => toSet.has(id))) blocked.add(from);
        }
    }

    return blocked;
}
