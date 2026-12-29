/**
 * 空闲预热 3D 导演台的站立 FBX 模板（~3.4MB）。
 * 让首次打开导演台时浏览器 HTTP 缓存已命中，直接显示完整模型（配合 Viewport3D 的胶囊占位兜底）。
 * 注意：本模块刻意不 import three / director3d 代码，避免把 three-vendor 或 director3d 大 chunk 拉进预取。
 */

const STANDING_FBX_URLS = [
    '/models/director3d/female-standing-pose.fbx',
    '/models/director3d/female-standing-pose-1.fbx',
];

let scheduled = false;

export function preloadDirector3dAssets(): void {
    if (scheduled || typeof window === 'undefined') return;
    scheduled = true;
    STANDING_FBX_URLS.forEach((url, index) => {
        // 逐个错开预热，避免与首屏其它请求抢占带宽；失败静默，不影响任何功能
        setTimeout(() => {
            fetch(url, { cache: 'force-cache' }).catch(() => {});
        }, index * 200);
    });
}
