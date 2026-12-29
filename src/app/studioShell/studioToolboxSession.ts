import { getStudioView, goStudioCanvas, goStudioToolbox } from './studioShellStore';

export type StudioToolboxImageRequest = {
    id: number;
    previewUrl: string;
    sourceUrl: string;
};

export type StudioToolboxActiveTool = { id: string; label: string };

type StudioToolboxSurface = {
    catalog: number;
    request: StudioToolboxImageRequest | null;
    activeTool: StudioToolboxActiveTool | null;
    screen: string;
    reopen: number;
    closed: number;
};

type Listener = () => void;

let request: StudioToolboxImageRequest | null = null;
let seq = 0;
let catalog = 0;
let activeTool: StudioToolboxActiveTool | null = null;
let toolboxScreen = 'home';
let reopen = 0;
let closed = 0;
let surface: StudioToolboxSurface = { catalog, request, activeTool, screen: toolboxScreen, reopen, closed };
const listeners = new Set<Listener>();
const serverSurface: StudioToolboxSurface = { catalog: 0, request: null, activeTool: null, screen: 'home', reopen: 0, closed: 0 };

function emit(): void {
    surface = { catalog, request, activeTool, screen: toolboxScreen, reopen, closed };
    listeners.forEach((listener) => listener());
}

export function subscribeStudioToolboxImage(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function getStudioToolboxSurface(): StudioToolboxSurface {
    return surface;
}

export function getStudioToolboxServerSurface(): StudioToolboxSurface {
    return serverSurface;
}

/** 记住最近打开的工具，供画布和工具页来回切换。回到工具列表时不清除。 */
export function syncStudioToolboxScreen(next: string, label = ''): void {
    const screenChanged = toolboxScreen !== next;
    const toolChanged = next !== 'home' && !!label && (activeTool?.id !== next || activeTool.label !== label);
    if (!screenChanged && !toolChanged) return;
    if (screenChanged) toolboxScreen = next;
    if (toolChanged) activeTool = { id: next, label };
    emit();
}

/** 回到上次选中的工具，不把列表重置掉。 */
export function reopenStudioToolboxTool(): void {
    if (!activeTool) return;
    reopen += 1;
    emit();
    goStudioToolbox();
}

export function openStudioToolboxTool(id: string, label: string): void {
    activeTool = { id, label };
    toolboxScreen = id;
    reopen += 1;
    emit();
    goStudioToolbox();
}

/** 关闭最近工具记录，同时结束这一轮工具工作区，释放保留的页面和任务。 */
export function closeStudioToolboxTool(): void {
    if (!activeTool && !request) return;
    activeTool = null;
    request = null;
    toolboxScreen = 'home';
    closed += 1;
    if (getStudioView() === 'toolbox') goStudioCanvas();
    emit();
}

export function getStudioToolboxImageRequest(): StudioToolboxImageRequest | null {
    return request;
}

/** 侧栏「工具」回到工具列表，不直接进入某个工具。 */
export function openStudioToolboxHome(): void {
    catalog += 1;
    goStudioToolbox();
    emit();
}

/** 把一张图片直接送进工具里的改图。 */
export function openStudioToolboxImage(previewUrl: string, sourceUrl = previewUrl): void {
    const preview = previewUrl.trim();
    const source = (sourceUrl || previewUrl).trim();
    if (!preview && !source) return;
    request = { id: ++seq, previewUrl: preview || source, sourceUrl: source || preview };
    goStudioToolbox();
    emit();
}
