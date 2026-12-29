import { useEffect, useMemo, useState } from 'react';
import { initializePromptLibrary } from '../../utils/stateInitializers';
import { PROMPT_LIBRARY_KEY } from '../../config/prompts';
import type { PromptItem } from '../../types';
import type { CanvasNodeContentServices } from '../../components/nodes/CanvasNodeContentServices';

type PromptLibraryServices = Pick<CanvasNodeContentServices['libraries'],
    'promptLibrary' | 'setPromptLibrary' | 'promptLibraryCollapsed' |
    'setPromptLibraryCollapsed' | 'promptLibraryForm' | 'setPromptLibraryForm'>;

// Keep the shared Agent storage contract; UI state belongs to this feature.
export function useCanvasPromptLibraryServices(): PromptLibraryServices {
    const [promptLibrary, setPromptLibrary] = useState<PromptItem[]>(() => initializePromptLibrary());
    const [promptLibraryCollapsed, setPromptLibraryCollapsed] = useState(false);
    const [promptLibraryForm, setPromptLibraryForm] = useState({ name: '', prompt: '' });

    useEffect(() => {
        try {
            localStorage.setItem(PROMPT_LIBRARY_KEY, JSON.stringify(promptLibrary));
        } catch {}

    }, [promptLibrary]);

    // 跨标签页同步：其他标签页修改提示词库时，当前页同步更新
    useEffect(() => {
        const onStorage = (e: StorageEvent) => {
            if (e.key === PROMPT_LIBRARY_KEY && e.newValue) {
                try {
                    const parsed = JSON.parse(e.newValue) as PromptItem[];
                    if (Array.isArray(parsed)) setPromptLibrary(parsed);
                } catch {}
            }
        };
        window.addEventListener('storage', onStorage);
        return () => window.removeEventListener('storage', onStorage);
    }, []);


    return useMemo(() => ({
        promptLibrary, setPromptLibrary, promptLibraryCollapsed, setPromptLibraryCollapsed,
        promptLibraryForm, setPromptLibraryForm,
    }), [promptLibrary, promptLibraryCollapsed, promptLibraryForm]);
}
