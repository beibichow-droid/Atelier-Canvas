import { describe, expect, it } from 'vitest';
import { createProjectSaveSession } from './projectSaveSession';
import { guardProjectOpenWrite } from './projectOpenWriteGuard';
import { ProjectAutosaveDeltaTracker, type ProjectAutosaveTrackableState } from '../../utils/projectAutosavePatch';

const source = (): ProjectAutosaveTrackableState => ({
    nodes: [{ id: 'n', type: 'gen-image', x: 1, y: 2, width: 300, height: 200, settings: { prompt: '原提示词' } }],
    connections: [], groups: [], canvasTextBoxes: [], canvasDoodleStrokes: [], view: { x: 0, y: 0, zoom: 1 },
});
describe('persistence document lease and receipt', () => {
    it('retains the submitted immutable source without cloning the canvas', () => {
        const clock = createProjectSaveSession(), document = source();
        const lease = clock.capture(document)!, receipt = lease.receipt('copy', 'snapshot');
        expect(receipt.source).toBe(document); expect(receipt.source.nodes).toBe(document.nodes);
        expect(receipt.projectId).toBe('copy'); expect(receipt.isCurrent()).toBe(true);
    });
    it.each(['open-other', 'reopen-same', 'clear', 'failed-open', 'unmount'])('invalidates saves on %s', action => {
        const clock = createProjectSaveSession(), lease = clock.capture(source())!;
        if (action === 'unmount') clock.dispose();
        else { clock.replace(action === 'clear'); if (action === 'failed-open') clock.setReady(true); }
        expect(lease.isCurrent()).toBe(false); expect(lease.receipt('a', 's').isCurrent()).toBe(false);
    });
    it('cannot submit while opening and does not revive a stale receipt after load completion', () => {
        const clock = createProjectSaveSession(), receipt = clock.capture(source())!.receipt('a', 's');
        clock.replace(false); expect(clock.capture(source())).toBeNull();
        clock.setReady(true); expect(clock.capture(source())).not.toBeNull(); expect(receipt.isCurrent()).toBe(false);
    });
    it('StrictMode remount permits new saves but never revives old completions', () => {
        const clock = createProjectSaveSession(), lease = clock.capture(source())!;
        clock.dispose(); expect(clock.capture(source())).toBeNull(); clock.activate();
        expect(clock.capture(source())!.isCurrent()).toBe(true); expect(lease.isCurrent()).toBe(false);
    });
    it('allows normal save-as adoption without invalidating the source document', () => {
        const clock = createProjectSaveSession(), lease = clock.capture(source())!;
        let id: string | null = null;
        guardProjectOpenWrite<string | null>(update => { id = typeof update === 'function' ? update(id) : update; }, lease.isCurrent)('copy');
        expect(id).toBe('copy'); expect(lease.receipt('copy', 's').isCurrent()).toBe(true);
    });
    it.each(['before-enqueue', 'before-react-evaluation'])('guards identity and receipt at %s', timing => {
        const clock = createProjectSaveSession(), lease = clock.capture(source())!;
        const queue: Array<(previous: string) => string> = [];
        const publish = guardProjectOpenWrite<string>(updater => queue.push(updater as (previous: string) => string), lease.isCurrent);
        if (timing === 'before-enqueue') clock.replace();
        publish('old-id'); publish('old-name'); publish('old-snapshot');
        if (timing === 'before-react-evaluation') clock.replace();
        expect(queue.map(update => update('new-project'))).toEqual(timing === 'before-enqueue' ? [] : ['new-project', 'new-project', 'new-project']);
    });
    it.each(['position', 'settings', 'add', 'delete', 'connections', 'groups', 'text', 'doodle', 'view'])('acknowledges only submitted data, retaining later %s edits', change => {
        const before = source(), tracker = new ProjectAutosaveDeltaTracker(); tracker.reset(before);
        const receipt = createProjectSaveSession().capture(before)!.receipt('a', 's');
        const next = { ...before };
        if (change === 'position') next.nodes = [{ ...before.nodes[0], x: 20 }];
        if (change === 'settings') next.nodes = [{ ...before.nodes[0], settings: { prompt: '新提示词', model: 'other' } }];
        if (change === 'add') next.nodes = [...before.nodes, { ...before.nodes[0], id: 'new' }];
        if (change === 'delete') next.nodes = [];
        if (change === 'connections') next.connections = [];
        if (change === 'groups') next.groups = [];
        if (change === 'text') next.canvasTextBoxes = [];
        if (change === 'doodle') next.canvasDoodleStrokes = [];
        if (change === 'view') next.view = { x: 5, y: 3, zoom: 2 };
        tracker.commit(receipt.source);
        expect(tracker.capture(next)).not.toBeNull();
        tracker.commit(next); expect(tracker.capture(next)).toBeNull();
    });
});
