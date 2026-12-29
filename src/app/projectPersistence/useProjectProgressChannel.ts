import { useCallback, useState } from 'react';
import { createProjectProgressStore } from './projectProgressStore';
import { toastProjectOpenSuccess } from '../../utils/toastStore';

/** Stable reporting commands; the owner does not subscribe to the UI snapshots it publishes. */
export function useProjectProgressChannel(success: (message: string) => void) {
    const [store] = useState(createProjectProgressStore);
    const onProgress = useCallback((percent: number, message: string) => {
        store.report(percent, message);
        if (percent >= 100 && message) {
            try { (message === '加载完成' || message === '保存完成' ? toastProjectOpenSuccess : success)(message); } catch {}
        }
    }, [success, store]);
    const onStripped = useCallback(() => {
        try { success('部分过大素材已省略，项目已保存'); } catch {}
    }, [success]);
    return { store, onProgress, onStripped };
}
