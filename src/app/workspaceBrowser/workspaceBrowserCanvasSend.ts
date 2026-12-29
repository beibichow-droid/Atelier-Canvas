type Sender = (urls: string[]) => Promise<void> | void;

let sender: Sender | null = null;

export function registerWorkspaceBrowserCanvasSend(fn: Sender | null) {
    sender = fn;
}

export async function sendWorkspaceBrowserImagesToCanvas(urls: string[]) {
    if (!sender) throw new Error('canvas send not ready');
    await sender(urls);
}
