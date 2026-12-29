/** 让出主线程一帧，便于平移/绘制先于重逻辑执行（ComfyUI 队列风格） */
export function yieldToMain(): Promise<void> {
    const sched = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
    if (sched?.yield) {
        return sched.yield();
    }
    return new Promise((resolve) => {
        requestAnimationFrame(() => resolve());
    });
}

/** API 完成态 UI 提交前让出 1～2 帧，避免与 Network 回调同帧挤爆主线程 */
export async function yieldBeforeGenCompletionUi(): Promise<void> {
    // 最小化窗口可能暂停动画帧，生成结果仍需及时写回。
    if (typeof document !== 'undefined' && document.hidden) return;
    await yieldToMain();
    await new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
    });
}
