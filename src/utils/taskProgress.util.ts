/**
 * qiaodomayi-style agent task progress — pure functions.
 * Status machine, progress, and snapshot helpers. No UI deps.
 */

export type TaskStatus = 'pending' | 'in_progress' | 'completed';

export interface AgentTaskItem {
    task_id: string;
    subject: string;
    description?: string;
    active_form?: string;
    status: TaskStatus;
}

export interface AgentTaskSnapshot {
    schema_version: 'agent_task_snapshot.v1';
    plan_ready: boolean;
    tasks: AgentTaskItem[];
    /** todowrite 锁定后不再被画布回执推导覆盖 */
    source?: 'todowrite' | 'derived';
}

export interface TaskRow {
    content: string;
    status?: string;
    activeForm?: string;
    taskId?: string;
    description?: string;
}

export interface TaskProgress {
    total: number;
    completed: number;
    inProgress: number;
    pending: number;
}

export interface TaskView {
    items: TaskRow[];
    progress: TaskProgress;
    digest: string;
    allCompleted: boolean;
}

export function normalizeStatus(status: unknown): TaskStatus | 'unknown' {
    if (status === 'completed') return 'completed';
    if (status === 'in_progress') return 'in_progress';
    if (status === 'pending') return 'pending';
    return 'unknown';
}

export const isCompleted = (status: unknown): boolean => normalizeStatus(status) === 'completed';
export const isInProgress = (status: unknown): boolean => normalizeStatus(status) === 'in_progress';

export function computeProgress(rows: readonly TaskRow[]): TaskProgress {
    return rows.reduce<TaskProgress>(
        (acc, row) => {
            acc.total += 1;
            const s = normalizeStatus(row.status);
            if (s === 'completed') acc.completed += 1;
            else if (s === 'in_progress') acc.inProgress += 1;
            else acc.pending += 1;
            return acc;
        },
        { total: 0, completed: 0, inProgress: 0, pending: 0 },
    );
}

export function digestRows(rows: readonly TaskRow[]): string {
    return rows.map((r) => [r.taskId ?? '', r.content, r.description ?? ''].join('')).join('');
}

export function snapshotToRows(snapshot: AgentTaskSnapshot | null | undefined): TaskRow[] {
    if (!snapshot || !Array.isArray(snapshot.tasks)) return [];
    return snapshot.tasks
        .map((t) => (t && typeof t === 'object' ? t : null))
        .filter((t): t is AgentTaskItem => t !== null)
        .map((t) => ({
            content: typeof t.subject === 'string' ? t.subject : '',
            status: typeof t.status === 'string' ? t.status : undefined,
            activeForm: typeof t.active_form === 'string' ? t.active_form : undefined,
            taskId: typeof t.task_id === 'string' ? t.task_id : undefined,
            description: typeof t.description === 'string' ? t.description : undefined,
        }))
        .filter((r) => r.content.length > 0);
}

export function todosToRows(todos: unknown): TaskRow[] {
    if (!Array.isArray(todos)) return [];
    return todos
        .map((t) => (t && typeof t === 'object' ? (t as Record<string, unknown>) : null))
        .filter((t): t is Record<string, unknown> => t !== null)
        .map((t) => ({
            content: typeof t.content === 'string' ? t.content : typeof t.subject === 'string' ? t.subject : '',
            status: typeof t.status === 'string' ? t.status : undefined,
            activeForm:
                typeof t.activeForm === 'string'
                    ? t.activeForm
                    : typeof t.active_form === 'string'
                      ? t.active_form
                      : undefined,
            taskId: typeof t.task_id === 'string' ? t.task_id : typeof t.id === 'string' ? t.id : undefined,
            description: typeof t.description === 'string' ? t.description : undefined,
        }))
        .filter((r) => r.content.length > 0);
}

export function isValidSnapshot(value: unknown): value is AgentTaskSnapshot {
    if (!value || typeof value !== 'object') return false;
    const v = value as Record<string, unknown>;
    if (v.schema_version !== 'agent_task_snapshot.v1') return false;
    if (typeof v.plan_ready !== 'boolean') return false;
    if (!Array.isArray(v.tasks)) return false;
    return v.tasks.every((task) => {
        if (!task || typeof task !== 'object') return false;
        const t = task as Record<string, unknown>;
        return (
            typeof t.task_id === 'string' &&
            t.task_id.length > 0 &&
            typeof t.subject === 'string' &&
            t.subject.length > 0 &&
            (t.status === 'pending' || t.status === 'in_progress' || t.status === 'completed')
        );
    });
}

export function todosToSnapshot(todos: unknown, source: AgentTaskSnapshot['source'] = 'todowrite'): AgentTaskSnapshot | null {
    const rows = todosToRows(todos);
    if (rows.length === 0) return null;
    const tasks: AgentTaskItem[] = rows.map((row, index) => ({
        task_id: row.taskId || `todo-${index + 1}`,
        subject: row.content,
        description: row.description,
        active_form: row.activeForm,
        status: normalizeStatus(row.status) === 'unknown' ? 'pending' : (normalizeStatus(row.status) as TaskStatus),
    }));
    return {
        schema_version: 'agent_task_snapshot.v1',
        plan_ready: true,
        source,
        tasks,
    };
}

export function viewFromSnapshot(snapshot: AgentTaskSnapshot | null | undefined): TaskView | null {
    if (snapshot?.plan_ready !== true) return null;
    const items = snapshotToRows(snapshot);
    if (items.length === 0) return null;
    const progress = computeProgress(items);
    return {
        items,
        progress,
        digest: digestRows(items),
        allCompleted: progress.total > 0 && progress.completed === progress.total,
    };
}

export function capsuleFromSnapshot(snapshot: AgentTaskSnapshot | null | undefined): TaskView | null {
    const view = viewFromSnapshot(snapshot);
    return view?.allCompleted ? null : view;
}

export function formatProgress(current: number, total: number): string {
    return `已完成 ${current} / ${total}`;
}

export function formatSummary(total: number, completed: number): string {
    return `共 ${total} 个任务，已完成 ${completed} 个`;
}

export function rowKey(row: TaskRow, index: number): string {
    return `${row.taskId ?? row.content}-${row.status ?? 'unknown'}-${index}`;
}

export function pickActiveIndex(rows: readonly TaskRow[]): number {
    const inProgressIndex = rows.findIndex((r) => isInProgress(r.status));
    if (inProgressIndex >= 0) return inProgressIndex;
    return rows.findIndex((r) => !isCompleted(r.status));
}

export function pickActiveRow(rows: readonly TaskRow[]): TaskRow | null {
    const index = pickActiveIndex(rows);
    return index >= 0 ? rows[index] : null;
}
