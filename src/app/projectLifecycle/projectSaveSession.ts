import type { ProjectAutosaveTrackableState } from '../../utils/projectAutosavePatch';

/** A durable full-snapshot receipt. Source is the immutable React document submitted to IO,
 * not a second deep copy and never the live document at completion time. */
export interface ProjectSaveReceipt {
    projectId: string;
    snapshotId: string | null;
    source: ProjectAutosaveTrackableState;
    isCurrent(): boolean;
}

/** Persistence ownership clock. Saving/adopting a save-as id does not replace the document;
 * open/clear/unmount does, including reopening the same id or a failed open attempt. */
export function createProjectSaveSession() {
    let epoch = 0, active = true, ready = true;
    return {
        activate() { active = true; },
        dispose() { active = false; epoch++; },
        replace(nextReady = true) { epoch++; ready = nextReady; },
        setReady(value: boolean) { ready = value; },
        capture(source: ProjectAutosaveTrackableState) {
            if (!active || !ready) return null;
            const own = epoch;
            const isCurrent = () => active && epoch === own;
            return {
                source, isCurrent,
                receipt(projectId: string, snapshotId: string): ProjectSaveReceipt {
                    return { projectId, snapshotId, source, isCurrent };
                },
            };
        },
    };
}
