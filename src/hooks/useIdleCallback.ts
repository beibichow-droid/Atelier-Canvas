/**
 * 【深度工程优化】空闲回调封装
 * 
 * 封装requestIdleCallback，提供降级方案
 */

interface IdleCallbackOptions {
    timeout?: number;
}

/**
 * 在浏览器空闲时执行回调
 */
export const useIdleCallback = (callback: () => void, options?: IdleCallbackOptions): (() => void) => {
    let id: number | null = null;
    
    const schedule = () => {
        if (typeof requestIdleCallback !== 'undefined') {
            id = requestIdleCallback(callback, options);
        } else {
            // 降级：使用setTimeout延迟执行
            id = window.setTimeout(callback, options?.timeout || 1000);
        }
    };
    
    schedule();
    
    return () => {
        if (id !== null) {
            if (typeof cancelIdleCallback !== 'undefined') {
                cancelIdleCallback(id);
            } else {
                clearTimeout(id);
            }
        }
    };
};

/**
 * 立即执行空闲回调（如果支持）
 */
export const runIdleCallback = (callback: () => void, options?: IdleCallbackOptions): void => {
    if (typeof requestIdleCallback !== 'undefined') {
        requestIdleCallback(callback, options);
    } else {
        // 降级：使用setTimeout
        setTimeout(callback, options?.timeout || 100);
    }
};

export default useIdleCallback;
