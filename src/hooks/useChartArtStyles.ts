import { useState, useEffect, useMemo } from 'react';
import { BUILT_IN_STYLES, type CustomStyleTag } from './useScriptWriter';
import {
    readScreenwritingFromLocalStorage,
    SCREENWRITING_UPDATED_EVENT,
    SW_STORAGE_STYLES,
} from './scriptWriterCacheSync';

function readCustomStyles(): CustomStyleTag[] {
    const snap = readScreenwritingFromLocalStorage();
    return (Array.isArray(snap.customStyles) ? snap.customStyles : []) as CustomStyleTag[];
}

/** 画布分镜表等节点用的艺术风格列表（内置 + 剧本创作自定义，读 localStorage，不挂载 useScriptWriter） */
export function useChartArtStyles(): CustomStyleTag[] {
    const [customStyles, setCustomStyles] = useState<CustomStyleTag[]>(readCustomStyles);

    useEffect(() => {
        const sync = () => setCustomStyles(readCustomStyles());
        const onStorage = (e: StorageEvent) => {
            if (e.key === SW_STORAGE_STYLES || e.key === null) sync();
        };
        window.addEventListener('storage', onStorage);
        window.addEventListener('focus', sync);
        window.addEventListener(SCREENWRITING_UPDATED_EVENT, sync);
        return () => {
            window.removeEventListener('storage', onStorage);
            window.removeEventListener('focus', sync);
            window.removeEventListener(SCREENWRITING_UPDATED_EVENT, sync);
        };
    }, []);

    return useMemo(() => [...BUILT_IN_STYLES, ...customStyles], [customStyles]);
}
