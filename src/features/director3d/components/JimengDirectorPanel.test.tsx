import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
const mocks = vi.hoisted(() => ({ dropdowns: [] as any[], buttons: [] as any[], read: vi.fn(), resume: vi.fn(), build: vi.fn() }));
vi.mock('react/jsx-dev-runtime', async original => {
    const runtime = await original<any>();
    return { ...runtime, jsxDEV: (...args: any[]) => { if (args[0] === 'button') mocks.buttons.push(args[1]); return runtime.jsxDEV(...args); } };
});
vi.mock('../../../components/UI/NodeParamDropdown', () => ({ NodeParamDropdown: (props: any) => { mocks.dropdowns.push(props); return null; } }));
vi.mock('../../jimengWorkbench/jimengWorkbench', () => ({ workbenchRequest: vi.fn(), requireReply: (r: any) => r.data, mediaUrl: (url: string) => url }));
vi.mock('../jimengDirectorBridge', () => ({ DIRECTOR_JOB_KEY: 'director-test-job', newDirectorBuild: mocks.build, readJimengDirector: mocks.read, runDirectorBuild: mocks.resume }));
import { JimengDirectorPanel } from './JimengDirectorPanel';
import type { Director3DPersistedState } from '../director3dPersistence';

const source = { projectId: '6416e918-df10-4050-aa5e-a05194ff1787', nodeId: 'node_af6wzst400', versionId: 'v1', savedDraftVersion: 2, workspace: 'performance' as const };
const scene = { settings: {}, jimengDirector: source } as Director3DPersistedState;
let storage: Map<string, string>;
afterEach(() => vi.unstubAllGlobals());
beforeEach(() => {
    vi.clearAllMocks(); mocks.dropdowns = []; mocks.buttons = [];
    storage = new Map();
    vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) });
    mocks.read.mockResolvedValue({ scene, warnings: [] }); mocks.resume.mockResolvedValue({ scene, warnings: [] });
});
function render() {
    const onApply = vi.fn(), onComplete = vi.fn();
    const html = renderToStaticMarkup(createElement(JimengDirectorPanel, { scene, busy: false, onApply, onComplete }));
    const click = (label: string) => mocks.buttons.find(button => button.children === label)!.onClick();
    return { html, onApply, onComplete, click };
}
it('uses the shared dark rounded dropdown for all three fields instead of system select menus', () => {
    const { html } = render();
    expect(html).not.toContain('<select');
    expect(mocks.dropdowns.map(p => p.dropdownType)).toEqual(['project', 'node', 'workspace']);
    for (const props of mocks.dropdowns) {
        expect(props.isDark).toBe(true);
        expect(props.menuClassName).toContain('rounded-2xl');
        expect(props.buttonClassName).toContain('rounded-xl');
        expect(props.menuPlacement).toBe('auto');
    }
    expect(mocks.dropdowns[2].options.map((o: any) => o.label)).toEqual(['演出', '摆拍']);
});
it('applies a manually imported scene before returning to the director view', async () => {
    const { click, onApply, onComplete } = render();
    click('导入可编辑场景');
    await vi.waitFor(() => expect(onComplete).toHaveBeenCalledOnce());
    expect(onApply).toHaveBeenCalledWith(scene);
    expect(onApply.mock.invocationCallOrder[0]).toBeLessThan(onComplete.mock.invocationCallOrder[0]);
});
it('resumes the retained task, clears its record and returns after import without creating a new job', async () => {
    storage.set('director-test-job', JSON.stringify({ projectId: source.projectId, nodeId: source.nodeId, title: '原白模任务', batches: [[]], nextBatch: 0 }));
    const { click, onApply, onComplete } = render();
    click('恢复原任务');
    await vi.waitFor(() => expect(onComplete).toHaveBeenCalledOnce());
    expect(onApply).toHaveBeenCalledWith(scene);
    expect(mocks.build).not.toHaveBeenCalled();
    expect(storage.has('director-test-job')).toBe(false);
});
it('keeps warnings visible instead of closing over an incomplete import', async () => {
    mocks.read.mockResolvedValue({ scene, warnings: ['未导入专属角色'] });
    const { click, onApply, onComplete } = render();
    click('导入可编辑场景');
    await vi.waitFor(() => expect(onApply).toHaveBeenCalledOnce());
    expect(onComplete).not.toHaveBeenCalled();
});
