import { expect, it, vi } from 'vitest';
import { toCanvasNodeRendererFocusDial } from './toCanvasNodeRendererFocusDial';

it('aliases focus-edit session fields and keeps dial/focus handlers identical', () => {
    const connectionDial = {
        visible: true,
        nodeId: 'n1',
        portDirection: 'output' as const,
        x: 10,
        y: 20,
        options: [{ type: 'gen-image', label: '图' }],
    };
    const handleShowConnectionDial = vi.fn();
    const handleHideConnectionDial = vi.fn();
    const handleConnectionDialSelect = vi.fn();
    const toggle = vi.fn();
    const selectSource = vi.fn();
    const openTargetPrompt = vi.fn();
    const pointPick = vi.fn();
    const changeLevel = vi.fn();
    const remove = vi.fn();
    const analyses = { src: [] };
    const result = toCanvasNodeRendererFocusDial({
        dial: {
            connectionDial,
            handleShowConnectionDial,
            handleHideConnectionDial,
            handleConnectionDialSelect,
        },
        focusEdit: {
            state: {
                targetId: 'gen-1',
                activeSourceId: 'src',
                analyzingId: 'src',
                analyses,
            },
            toggle,
            selectSource,
            openTargetPrompt,
            pointPick,
            changeLevel,
            remove,
        },
    });

    expect(result.connectionDial).toBe(connectionDial);
    expect(result.handleShowConnectionDial).toBe(handleShowConnectionDial);
    expect(result.handleHideConnectionDial).toBe(handleHideConnectionDial);
    expect(result.handleConnectionDialSelect).toBe(handleConnectionDialSelect);
    expect(result.focusEditTargetGenNodeId).toBe('gen-1');
    expect(result.focusEditActiveSourceNodeId).toBe('src');
    expect(result.focusEditAnalyzingNodeId).toBe('src');
    expect(result.focusEditAnalysesByNodeId).toBe(analyses);
    expect(result.toggleFocusEdit).toBe(toggle);
    expect(result.handleFocusEditSelectSourceNode).toBe(selectSource);
    expect(result.handleFocusEditOpenTargetPrompt).toBe(openTargetPrompt);
    expect(result.handleFocusEditPointPick).toBe(pointPick);
    expect(result.handleFocusEditLevelChange).toBe(changeLevel);
    expect(result.clearFocusEditAnalysis).toBe(remove);
    expect(Object.keys(result).sort()).toEqual([
        'clearFocusEditAnalysis',
        'connectionDial',
        'focusEditActiveSourceNodeId',
        'focusEditAnalysesByNodeId',
        'focusEditAnalyzingNodeId',
        'focusEditTargetGenNodeId',
        'handleConnectionDialSelect',
        'handleFocusEditLevelChange',
        'handleFocusEditOpenTargetPrompt',
        'handleFocusEditPointPick',
        'handleFocusEditSelectSourceNode',
        'handleHideConnectionDial',
        'handleShowConnectionDial',
        'toggleFocusEdit',
    ]);
});
