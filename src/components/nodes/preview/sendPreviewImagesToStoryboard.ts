type Grid = { rows: number; cols: number };
type Input = {
    targetId: string;
    primaryUrl: string;
    images: readonly string[];
    isMultiImage: boolean;
};
type Ports = {
    current: () => boolean;
    confirm: (message: string) => boolean;
    split: (nodeId: string, imageUrl: string, grid: Grid, current: () => boolean) => Promise<unknown>;
};

/** 目标节点提交后执行；顺序拆图，保留取消确认时按网格拆首图的既有语义。 */
export async function sendPreviewImagesToStoryboard({ targetId, primaryUrl, images, isMultiImage }: Input, ports: Ports) {
    if (!ports.current()) return;
    const multiple = isMultiImage && images.length > 1;
    const cols = multiple ? Math.ceil(Math.sqrt(images.length)) : 2;
    const grid = { rows: multiple ? Math.ceil(images.length / cols) : 2, cols };
    const all = multiple && ports.confirm(`检测到${images.length}张图片，是否要将所有图片拆分为分镜镜头？\n\n点击"确定"将每张图片作为一个镜头，点击"取消"将第一张图片按${grid.rows}x${grid.cols}网格拆分。`);
    if (all) {
        for (const image of images) {
            if (!ports.current()) return;
            await ports.split(targetId, image, { rows: 1, cols: 1 }, ports.current);
        }
    } else if (ports.current()) {
        await ports.split(targetId, primaryUrl, grid, ports.current);
    }
}
