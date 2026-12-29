/** Native folder imports keep their separate streaming/copy path. This picker reads JSON only. */
export async function readProjectJsonFile(): Promise<unknown | null> {
    let text: string;
    if (typeof window !== 'undefined' && '__TAURI__' in window) {
        const { open } = await import('@tauri-apps/plugin-dialog');
        const selected = await open({ multiple: false, filters: [{ name: 'JSON', extensions: ['json'] }], title: '选择项目 JSON 文件' });
        const path = Array.isArray(selected) ? selected[0] : selected;
        if (!path) return null;
        const { readTextFile } = await import('@tauri-apps/plugin-fs');
        text = await readTextFile(path);
    } else {
        const file = await new Promise<File | null>(resolve => {
            const input = document.createElement('input');
            input.type = 'file'; input.accept = '.json';
            input.onchange = () => resolve(input.files?.[0] ?? null);
            input.addEventListener('cancel', () => resolve(null), { once: true });
            input.click();
        });
        if (!file) return null;
        text = await file.text();
    }
    try { return JSON.parse(text); }
    catch (error) { throw new Error('JSON 文件格式错误: ' + (error as Error).message); }
}
