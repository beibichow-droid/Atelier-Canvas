import { expect, it, vi } from 'vitest';
import {
    toCanvasGroupChromeCommands,
    toCanvasGroupChromeVisual,
    toGroupFrameAtmosphere,
} from './toCanvasGroupChromeBindings';

it('aliases connectingGroupOutputId onto chrome connectingGroupId without overlay select', () => {
    const groups: never[] = [];
    const nodes: never[] = [];
    const effectiveView = { x: 1, y: 2, zoom: 1 };
    const selectionBox = { startX: 0, startY: 0, endX: 4, endY: 4 };
    const selectionBoxDivRef = { current: null };
    const visual = toCanvasGroupChromeVisual({
        groups,
        nodes,
        effectiveView,
        selectedGroupId: 'g1',
        isDark: true,
        isDownloading: false,
        connectingGroupOutputId: 'g1',
        selectionBox,
        selectionBoxDivRef: selectionBoxDivRef as never,
        isSelecting: true,
    });
    expect(visual.view).toBe(effectiveView);
    expect(visual.connectingGroupId).toBe('g1');
    expect(visual.groups).toBe(groups);
    expect(visual.nodes).toBe(nodes);
    expect(visual.selectionBox).toBe(selectionBox);
    expect(visual.isSelecting).toBe(true);
    expect('connectingGroupOutputId' in visual).toBe(false);
    expect('onGroupSelect' in visual).toBe(false);
    expect('handleGroupSelect' in visual).toBe(false);
    expect('groupConnectionBlocked' in visual).toBe(false);
});

it('binds setSelectedGroupId as chrome onGroupSelect, not overlay handleGroupSelect', () => {
    const setSelectedGroupId = vi.fn();
    const handleGroupSelect = vi.fn();
    const handleGroupResize = vi.fn();
    const updateGroupName = vi.fn();
    const handleGroupResizeStart = vi.fn();
    const handleGroupResizeEnd = vi.fn();
    const handleStartGroupConnect = vi.fn();
    const updateGroupColor = vi.fn();
    const deleteGroup = vi.fn();
    const executeGroup = vi.fn();
    const handleArrangeGroup = vi.fn();
    const handleDownloadGroup = vi.fn();
    const handleDemoGroup = vi.fn();
    const commands = toCanvasGroupChromeCommands({
        setSelectedGroupId,
        handleGroupResize,
        updateGroupName,
        handleGroupResizeStart,
        handleGroupResizeEnd,
        handleStartGroupConnect,
        updateGroupColor,
        deleteGroup,
        executeGroup,
        handleArrangeGroup,
        handleDownloadGroup,
        handleDemoGroup,
    });
    expect(commands.onGroupSelect).toBe(setSelectedGroupId);
    expect(commands.onGroupSelect).not.toBe(handleGroupSelect);
    expect(commands.onGroupResize).toBe(handleGroupResize);
    expect(commands.onGroupNameChange).toBe(updateGroupName);
    expect(commands.onStartGroupConnect).toBe(handleStartGroupConnect);
    expect(commands.onGroupDelete).toBe(deleteGroup);
    expect(commands.onGroupExecute).toBe(executeGroup);
    expect(commands.onArrangeGroup).toBe(handleArrangeGroup);
    expect(commands.onDownloadGroup).toBe(handleDownloadGroup);
    expect(commands.onDemoGroup).toBe(handleDemoGroup);
    expect('handleGroupSelect' in commands).toBe(false);
    expect('groupConnectionBlocked' in commands).toBe(false);
});

it('projects group atmosphere without marquee or overlay commands', () => {
    const groups: never[] = [];
    const nodes: never[] = [];
    const atmosphere = toGroupFrameAtmosphere({
        groups,
        nodes,
        isDark: true,
        selectedGroupId: 'g1',
    });
    expect(atmosphere.groups).toBe(groups);
    expect(atmosphere.nodes).toBe(nodes);
    expect(atmosphere.isDark).toBe(true);
    expect(atmosphere.selectedGroupId).toBe('g1');
    expect('selectionBox' in atmosphere).toBe(false);
    expect('onGroupSelect' in atmosphere).toBe(false);
    expect('connectingGroupId' in atmosphere).toBe(false);
});
