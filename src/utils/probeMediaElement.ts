const POOL_ID = 'canvas-probe-media-pool';

function ensurePool(): HTMLElement | null {
    if (typeof document === 'undefined' || !document.body) return null;
    const existing = document.getElementById(POOL_ID);
    if (existing) return existing;
    const pool = document.createElement('div');
    pool.id = POOL_ID;
    pool.setAttribute('aria-hidden', 'true');
    pool.style.cssText =
        'display:none!important;position:fixed;left:-9999px;top:-9999px;width:0;height:0;overflow:hidden;pointer-events:none;contain:strict';
    document.body.appendChild(pool);
    return pool;
}

/** 探测用 media 必须离开画布 transform，否则 WebView 会在世界坐标里画出一块原生黑窗。 */
export function parkProbeMediaElement(el: HTMLMediaElement & { playsInline?: boolean; disablePictureInPicture?: boolean }): void {
    el.muted = true;
    el.playsInline = true;
    el.controls = false;
    el.setAttribute('aria-hidden', 'true');
    el.setAttribute('width', '0');
    el.setAttribute('height', '0');
    try {
        el.disablePictureInPicture = true;
    } catch {
        /* ignore */
    }
    el.style.cssText =
        'display:none!important;width:0!important;height:0!important;opacity:0!important;pointer-events:none!important;position:absolute;left:-9999px;top:-9999px';
    const pool = ensurePool();
    if (pool && el.parentNode !== pool) pool.appendChild(el);
}
