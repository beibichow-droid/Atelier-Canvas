import { describe, expect, it, vi } from 'vitest';
import { buildCanvasAgentCapabilities } from '../../config/canvasAgentCapabilities';
import { buildSafeCanvasAgentStateSnapshot } from '../../utils/canvasAgentBridgeState';
import { createCanvasAgentSnapshotReader, type CanvasAgentSnapshotInput } from '../canvasAgent/canvasAgentSnapshotReader';

function setup() {
    const input: CanvasAgentSnapshotInput = {
        projectId: 'project-a', projectName: 'Canvas',
        view: { x: 0, y: 0, zoom: 1 }, canvasSize: { width: 1200, height: 800 },
        selectedNodeId: 'a', selectedNodeIds: new Set(['a']),
        nodes: [
            { id: 'a', type: 'gen-video', x: 0, y: 0, width: 200, height: 160, settings: { duration: 5 } },
            { id: 'b', type: 'gen-image', x: 300, y: 0, width: 200, height: 160 },
        ],
        connections: [], capabilities: buildCanvasAgentCapabilities(),
        visibleApiConfigs: [{ id: 'model', type: 'Image', provider: 'Default', modelName: 'Nano Banana 2', key: 'PRIVATE_API_KEY', url: 'https://private.example.test' }],
    };
    const build = vi.fn(buildSafeCanvasAgentStateSnapshot);
    return { input, build, reader: createCanvasAgentSnapshotReader(build) };
}

describe('canvas agent snapshot reader', () => {
    it('reuses a safe snapshot when document refs, revision and public metadata are unchanged', () => {
        const { input, reader, build } = setup();
        const first = reader.read(input);
        expect(reader.read({ ...input, selectedNodeIds: new Set(['a']) })).toBe(first);
        expect(build).toHaveBeenCalledOnce();
        expect(JSON.stringify(first)).not.toContain('PRIVATE_API_KEY');
        expect(JSON.stringify(first)).not.toContain('private.example.test');
    });

    it.each(['set', 'array'] as const)('invalidates %s multi-selection even when the primary selection is unchanged', (kind) => {
        const { input, reader } = setup();
        const first = reader.read(input);
        input.selectedNodeIds = kind === 'set' ? new Set(['a', 'b']) : ['a', 'b'];
        const next = reader.read(input);
        expect(next).not.toBe(first);
        expect(next.selectedNodeIds).toEqual(['a', 'b']);
        expect(next.nodes[1].isSelected).toBe(true);
    });

    it('detects in-place Set selection changes', () => {
        const { input, reader } = setup();
        reader.read(input);
        (input.selectedNodeIds as Set<string>).add('b');
        expect(reader.read(input).selectedNodeIds).toEqual(['a', 'b']);
    });

    it('isolates projects and clears the previous project change history', () => {
        const { input, reader } = setup();
        reader.read(input);
        input.nodes[0].nodeName = 'Changed in A';
        expect(reader.read(input).recentChanges).not.toHaveLength(0);
        const beforeSwitch = reader.read(input);
        const next = reader.read({ ...input, projectId: 'project-b' });
        expect(next.projectId).toBe('project-b');
        expect(next.recentChanges).toEqual([]);
        expect(next.stateVersion).toBe(1);
        expect(reader.read(input, false).stateVersion).toBe(beforeSwitch.stateVersion);
    });

    it.each(['provider', 'modelName', 'type'] as const)('refreshes model %s with the same model ID', (field) => {
        const { input, reader } = setup();
        const first = reader.read(input);
        const model = input.visibleApiConfigs[0];
        if (field === 'type') model.type = 'Video';
        else model[field] = 'Updated';
        const next = reader.read(input);
        expect(next).not.toBe(first);
        expect(next.visibleModels[0][field]).toBe(model[field]);
    });

    it('does not rebuild for API credential changes that are absent from the safe snapshot', () => {
        const { input, reader, build } = setup();
        const first = reader.read(input);
        input.visibleApiConfigs[0].key = 'ROTATED_PRIVATE_KEY';
        expect(reader.read(input)).toBe(first);
        expect(build).toHaveBeenCalledOnce();
    });

    it('refreshes public workflow descriptions and project names', () => {
        const { input, reader } = setup();
        reader.read(input);
        input.capabilities!.workflows[0].summary = 'Updated workflow';
        input.projectName = 'New name';
        const next = reader.read(input);
        expect(next.availableWorkflows[0].summary).toBe('Updated workflow');
        expect(next.projectName).toBe('New name');
    });

    it.each(['x', 'y', 'zoom', 'width', 'height'] as const)('invalidates even small viewport %s changes', (field) => {
        const { input, reader } = setup();
        const first = reader.read(input);
        if (field === 'width' || field === 'height') input.canvasSize![field] += 0.01;
        else input.view[field] += 0.0001;
        expect(reader.read(input)).not.toBe(first);
    });

    it('rebuilds for immutable document replacement and connection identifiers', () => {
        const { input, reader } = setup();
        reader.read(input);
        input.nodes = [{ ...input.nodes[0], settings: { duration: 10 } }, input.nodes[1]];
        expect(reader.read(input).nodes[0].duration).toBe(10);
        input.connections = [{ id: 'link', from: 'a', to: 'b' }];
        expect(reader.read(input).connections).toHaveLength(1);
        input.connections = [{ ...input.connections[0], id: 'new-link-id' }];
        expect(reader.read(input).connections[0].id).toBe('new-link-id');
    });

    it.each(['x', 'y', 'width', 'height'] as const)('detects out-of-band fractional node %s changes', (field) => {
        const { input, reader } = setup();
        const first = reader.read(input);
        input.nodes[0][field] += 0.01;
        const next = reader.read(input);
        expect(next.nodes[0][field]).toBe(input.nodes[0][field]);
        expect(next.stateVersion).toBeGreaterThan(first.stateVersion!);
    });

    it('detects in-place video duration and generated output changes', () => {
        const { input, reader } = setup();
        reader.read(input);
        input.nodes[0].settings!.duration = 10;
        expect(reader.read(input).nodes[0].duration).toBe(10);
        input.nodes[0].settings!.generatedImages = ['output'];
        const next = reader.read(input);
        expect(next.nodes[0].hasOutput).toBe(true);
        expect(next.projectIntelligence.integrity.generatedOutputCount).toBe(1);
    });

    it('detects reference asset changes without exposing private media URLs', () => {
        const { input, reader } = setup();
        input.nodes[0].type = 'input-image';
        reader.read(input);
        input.nodes[0].settings!._contentAssetId = 'asset-a';
        expect(reader.read(input).nodes[0]).toMatchObject({ referenceAssetId: 'asset-a', hasMedia: true });
        input.nodes[0].settings!._contentAssetId = 'asset-b';
        expect(reader.read(input).nodes[0].referenceAssetId).toBe('asset-b');
    });

    it('detects connection ID changes even when endpoints and array identity are unchanged', () => {
        const { input, reader } = setup();
        input.connections.push({ id: 'first', from: 'a', to: 'b' });
        reader.read(input);
        input.connections[0].id = 'second';
        expect(reader.read(input).connections[0].id).toBe('second');
    });

    it('retains legacy out-of-band mutation detection and explicit undo invalidation', () => {
        const { input, reader, build } = setup();
        const first = reader.read(input);
        input.nodes[0].prompt = 'New direction';
        const next = reader.read(input);
        expect(next.nodes[0].promptPreview).toBe('New direction');
        expect(next.stateVersion).toBeGreaterThan(first.stateVersion!);
        reader.invalidate();
        expect(reader.read(input)).not.toBe(next);
        expect(build).toHaveBeenCalledTimes(3);
    });
});
