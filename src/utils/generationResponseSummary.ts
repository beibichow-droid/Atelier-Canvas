/** Bounded diagnostics: never stringify image payloads just to truncate the resulting string. */
export function summarizeGenerationResponse(value: unknown): string {
    const summary: Record<string, unknown> = {};
    const fields = ['id', 'task_id', 'status', 'code', 'message', 'msg', 'error', 'failure_reason', 'progress'];
    const collect = (record: unknown, prefix = '') => {
        if (!record || typeof record !== 'object') return;
        const source = record as Record<string, unknown>;
        for (const key of fields) {
            const item = source[key];
            if (typeof item === 'string') summary[prefix + key] = item.slice(0, 160);
            else if (typeof item === 'number' || typeof item === 'boolean') summary[prefix + key] = item;
        }
        for (const key of ['data', 'images', 'results', 'output']) {
            if (Array.isArray(source[key])) summary[prefix + key + 'Count'] = source[key].length;
        }
    };
    collect(value);
    collect((value as { data?: unknown } | null)?.data, 'data.');
    return JSON.stringify(summary);
}
