/** Keep paths while traversing dropped folders; Chromium returns directory entries in batches. */
export const spineFilePath = (file: File) => (file.webkitRelativePath || file.name).replace(/\\/g, '/');
export const spineSkeletonFile = (file: File) => /\.(skel(\.bytes)?|json)$/i.test(file.name) && !/^project\.json$/i.test(file.name);

export function collectSpineDrop(data: DataTransfer, signal: AbortSignal): Promise<File[]> {
    const entries = Array.from(data.items || []).filter(item => item.kind === 'file').map(item => item.webkitGetAsEntry?.());
    const fallback = Array.from(data.files);
    if (!entries.some(Boolean)) return Promise.resolve(fallback);
    return (async () => {
        const files: File[] = []; let visited = 0, bytes = 0;
        const walk = async (entry: FileSystemEntry, path: string, depth: number): Promise<void> => {
            signal.throwIfAborted();
            if (++visited > 512 || depth > 12) throw new Error('文件夹过大，请拖入单个角色的 Spine 文件夹。');
            const name = path ? `${path}/${entry.name}` : entry.name;
            if (entry.isDirectory) {
                const reader = (entry as FileSystemDirectoryEntry).createReader();
                for (;;) {
                    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
                    if (!batch.length) break;
                    for (const child of batch) await walk(child, name, depth + 1);
                }
            } else if (entry.isFile) {
                const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
                bytes += file.size;
                if (bytes > 100 * 1024 * 1024) throw new Error('文件夹素材总量超过 100 MB。');
                Object.defineProperty(file, 'webkitRelativePath', { value: name }); files.push(file);
            }
        };
        for (const entry of entries) if (entry) await walk(entry, '', 0);
        signal.throwIfAborted(); return files;
    })();
}

export function spineAtlasImage(files: File[], atlasPath: string, page: string): File {
    if (!page || page.startsWith('/') || /[\\:\u0000-\u001f]/.test(page) || page.split('/').some(p => !p || p === '.' || p === '..')) throw new Error(`图集图片路径无效：${page}`);
    const directory = atlasPath.slice(0, atlasPath.lastIndexOf('/') + 1);
    const exact = files.filter(file => spineFilePath(file).toLowerCase() === `${directory}${page}`.toLowerCase());
    if (exact.length === 1) return exact[0];
    const flat = files.filter(file => !file.webkitRelativePath && file.name.toLowerCase() === page.split('/').at(-1)!.toLowerCase());
    if (!exact.length && flat.length === 1) return flat[0];
    throw new Error(exact.length || flat.length > 1 ? `有重复的图集图片：${page}` : `缺少图集图片：${page}，请导入完整的角色文件夹。`);
}
