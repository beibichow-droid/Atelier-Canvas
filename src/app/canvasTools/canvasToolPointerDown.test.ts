import { afterEach, expect, it, vi } from 'vitest';
import type { MouseEvent as ReactMouseEvent } from 'react';
import { routeCanvasToolPointerDown, type CanvasToolPointerDownPorts } from './canvasToolPointerDown';
class Pointer {}
function fixture({ background = true, wrapper = false, control = false, chrome = false } = {}) {
    vi.stubGlobal('PointerEvent', Pointer);
    const target = { id: background ? 'canvas-bg' : '', closest: vi.fn((selector: string) =>
        (wrapper && selector.includes('.node-wrapper')) || (control && selector.includes('button')) ||
        (chrome && selector.includes('data-gen-prompt-panel')) ? {} : null) };
    const event = { button: 0, target, currentTarget: {}, clientX: 17, clientY: 23,
        nativeEvent: { type: 'mousedown' }, preventDefault: vi.fn(), stopPropagation: vi.fn() };
    const ports: CanvasToolPointerDownPorts = { activeTool: 'select', subTool: 'brush', lastPenDownAt: 0, now: () => 1000,
        editingProjectName: false, finishProjectName: vi.fn(), focusEditing: false, cancelFocusAnalysis: vi.fn(),
        beginMarquee: vi.fn(), beginDoodle: vi.fn(), dismissEmptyState: vi.fn(), beginText: vi.fn(() => true), fallback: vi.fn() };
    return { event, ports, route: () => routeCanvasToolPointerDown(event as unknown as ReactMouseEvent<HTMLDivElement>, ports) };
}
afterEach(() => vi.unstubAllGlobals());
it('project name finishes first; non-left buttons retain canvas fallback', () => {
    const f = fixture(); f.ports.editingProjectName = true; f.ports.activeTool = 'text-create'; f.event.button = 1; f.route();
    expect(f.ports.finishProjectName).toHaveBeenCalledOnce(); expect(f.ports.fallback).toHaveBeenCalledWith(f.event); expect(f.ports.beginText).not.toHaveBeenCalled();
});
it('pen compatibility mouse is suppressed but actual PointerEvent reaches the brush', () => {
    const f = fixture(); f.ports.activeTool = 'doodle'; f.ports.lastPenDownAt = 700; f.route(); expect(f.ports.beginDoodle).not.toHaveBeenCalled();
    f.event.nativeEvent = Object.assign(new Pointer(), { type: 'pointerdown' }); f.route(); expect(f.ports.beginDoodle).toHaveBeenCalledOnce();
});
it.each(['brush', 'eraser'])('%s can paint over a node, consumes event, and dismisses empty state', tool => {
    const f = fixture({ background: false, wrapper: true }); f.ports.activeTool = 'doodle'; f.ports.subTool = tool; f.route();
    expect(f.ports.beginDoodle).toHaveBeenCalledWith(f.event.nativeEvent); expect(f.ports.dismissEmptyState).toHaveBeenCalledOnce();
    expect(f.event.preventDefault).toHaveBeenCalledOnce(); expect(f.event.stopPropagation).toHaveBeenCalledOnce(); expect(f.ports.fallback).not.toHaveBeenCalled();
});
it('controls are not paintable and fall through to existing canvas handling', () => {
    const f = fixture({ background: false, control: true }); f.ports.activeTool = 'doodle'; f.route();
    expect(f.ports.beginDoodle).not.toHaveBeenCalled(); expect(f.ports.fallback).toHaveBeenCalledOnce();
});
it('doodle selection only starts on background, leaving node interactions alone', () => {
    const f = fixture({ background: false, wrapper: true }); f.ports.activeTool = 'doodle'; f.ports.subTool = 'select'; f.route();
    expect(f.ports.beginMarquee).not.toHaveBeenCalled(); expect(f.ports.fallback).toHaveBeenCalledOnce();
    f.event.target.id = 'canvas-bg'; f.route(); expect(f.ports.beginMarquee).toHaveBeenCalledWith(f.event); expect(f.ports.beginDoodle).not.toHaveBeenCalled();
});
it('text-create only handles background and consumes only successful creation', () => {
    const f = fixture({ background: false }); f.ports.activeTool = 'text-create'; f.route(); expect(f.ports.beginText).not.toHaveBeenCalled();
    expect(f.ports.fallback).not.toHaveBeenCalled(); f.event.target.id = 'canvas-bg'; f.route();
    expect(f.ports.beginText).toHaveBeenCalledWith({ x: 17, y: 23 }); expect(f.event.preventDefault).toHaveBeenCalledOnce();
    vi.mocked(f.ports.beginText).mockReturnValue(false); f.route(); expect(f.event.preventDefault).toHaveBeenCalledOnce();
});
it.each([false, true])('focus analysis only cancels outside its chrome (chrome=%s)', chrome => {
    const f = fixture({ background: false, chrome }); f.ports.focusEditing = true; f.route();
    expect(f.ports.cancelFocusAnalysis).toHaveBeenCalledTimes(chrome ? 0 : 1); expect(f.ports.fallback).toHaveBeenCalledOnce();
});
