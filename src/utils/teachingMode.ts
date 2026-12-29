/** Recording view only. Records keep their original storage, identifiers and timestamps. */
export const TEACHING_MODE_KEY = 'qiaodoumayi_teaching_mode';
export const PENDING_TEACHING_MODE_KEY = 'qiaodoumayi_pending_teaching_mode';
export type TeachingRecord = { teaching?: boolean };

export function isTeachingMode(): boolean {
    try { return localStorage.getItem(TEACHING_MODE_KEY) === '1'; } catch { return false; }
}

export function isTeachingVisible(record: TeachingRecord): boolean {
    return !isTeachingMode() || record.teaching === true;
}

export function teachingTag(): TeachingRecord {
    return isTeachingMode() ? { teaching: true } : {};
}

/** Stamp creation, never reclassify existing records when a normal view edits them. */
export function markTeachingRecords<T extends TeachingRecord & { id: string | number }>(next: T[], previous: T[]): T[] {
    const byId = new Map(previous.map(item => [item.id, item]));
    return next.map(item => {
        const old = byId.get(item.id);
        return old?.teaching || (!old && isTeachingMode()) ? { ...item, teaching: true } : item;
    });
}

/** A filtered editor must retain records it cannot see. */
export function mergeTeachingRecords<T extends TeachingRecord>(all: T[], visible: T[]): T[] {
    return isTeachingMode() ? [...all.filter(item => !isTeachingVisible(item)), ...visible] : visible;
}

export function teachingDraftKey(key: string): string {
    return isTeachingMode() ? `${key}_teaching` : key;
}

export const isTeachingProjectId = (id: string) => id.startsWith('project_teaching_');
export const isProjectVisibleInTeaching = (record: { id: string }) => !isTeachingMode() || isTeachingProjectId(record.id);

/** Run before importing any stores: pagehide writers must still use the previous mode. */
export function applyPendingTeachingMode(storage: Storage, session: Storage): void {
    const pending = storage.getItem(PENDING_TEACHING_MODE_KEY);
    if (pending !== '0' && pending !== '1') return;
    storage.setItem(TEACHING_MODE_KEY, pending);
    session.removeItem('qiaodoumayi_studio_view');
    storage.removeItem(PENDING_TEACHING_MODE_KEY);
}
