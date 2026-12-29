import { goStudioCanvas } from '../app/studioShell/studioShellStore';

/**
 * App 注册画布的「工作区文件 → 画布」入口，Studio 首页的文件面板借它发送图片、视频、音频。
 * 首页不挂在画布组件树里，所以用模块级注册，和 canvasPinActionsStore 一样。
 */
export type StudioCanvasFileSender = (payload: { rootPath: string; relPath: string }) => Promise<void>;

let registered: StudioCanvasFileSender | null = null;

export function registerStudioCanvasFileSender(sender: StudioCanvasFileSender | null): void {
    registered = sender;
}

export function hasStudioCanvasFileSender(): boolean {
    return registered !== null;
}

/** 先切回画布，等两帧视口尺寸更新后再落点，节点放在当前画布中心。 */
export function sendStudioFileToCanvas(payload: { rootPath: string; relPath: string }): Promise<void> {
    const sender = registered;
    if (!sender) return Promise.reject(new Error('画布尚未就绪，请先打开一个画布'));
    goStudioCanvas();
    return new Promise((resolve, reject) => {
        requestAnimationFrame(() => requestAnimationFrame(() => { sender(payload).then(resolve, reject); }));
    });
}
