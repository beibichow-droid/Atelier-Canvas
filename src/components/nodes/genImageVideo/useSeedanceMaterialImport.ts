import { useCallback, useLayoutEffect, useRef, type ChangeEvent, type MutableRefObject } from 'react';
import type { GenImageVideoNodeInlineProps } from './types/genImageVideoNodeTypes';
import { importSeedanceMaterial } from './importSeedanceMaterial';
import { tUi } from '../../../i18n/uiLanguage';


type Options = Pick<GenImageVideoNodeInlineProps, 'node' | 'updateNode' | 'documentSession'> & {
    currentModel: string; enabled: boolean; replaceIndexRef: MutableRefObject<number | null>;
};
export function useSeedanceMaterialImport(options: Options) {
    const latest = useRef(options), lifetime = useRef<object | null>(null);
    useLayoutEffect(() => { latest.current = options; });
    useLayoutEffect(() => { lifetime.current = {}; return () => { lifetime.current = null; }; },
        [options.node.id, options.currentModel, options.documentSession, options.enabled]);
    return useCallback(async (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0]; event.target.value = '';
        const start = latest.current, token = lifetime.current;
        if (!file || !start.enabled || start.node.type !== 'gen-video') return;
        const replace = start.replaceIndexRef.current;
        start.replaceIndexRef.current = null;
        const get = () => {
            const p = latest.current;
            return token && lifetime.current === token && p.enabled ? { node: p.node, model: p.currentModel,
                max: 50, document: p.documentSession } : null;
        };
        const result = await importSeedanceMaterial(file, replace, get, settings => {
            const p = latest.current;
            p.updateNode(p.node.id, { settings });
            // 同帧完成的另一次导入也应看到这次已经提交的列表。
            latest.current = { ...p, node: { ...p.node, settings } };
        });
        if (result === 'full' && get()) alert(tUi("最多支持 {0} 个参考素材", get()!.max));
    }, []);
}
