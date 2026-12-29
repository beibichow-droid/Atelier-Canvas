import { useLayoutEffect, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import type { CanvasNode } from '../../types';
import { readImageDimensions } from '../../utils/readImageDimensions';
import { buildUrlOnlyNodePatch, isGlobalOssUploadEnabled, uploadBlobUrlToGlobalMaterialImage } from '../../utils/globalOssMaterial';
import { createDirectorScreenshotCommand, type DirectorScreenshotPorts } from './createDirectorScreenshotCommand';

type Ports = Pick<DirectorScreenshotPorts, 'document' | 'view' | 'generateId' | 'setNodes' | 'select' | 'success' | 'error'> & {
    directorIdRef: MutableRefObject<string | null>;
    nodesRef: MutableRefObject<CanvasNode[]>;
    prepareLocal: (url: string) => Promise<{ url: string; settingsExtras: Record<string, unknown> }>;
};
export function useDirectorScreenshotCommand(ports: Ports) {
    const latest = useRef(ports); latest.current = ports;
    const life = useRef({}), active = useRef(false);
    const [command] = useState(() => createDirectorScreenshotCommand(() => {
        const p = latest.current, token = life.current;
        return { ...p, directorId: p.directorIdRef.current, nodes: () => latest.current.nodesRef.current,
            active: () => active.current && token === life.current,
            screen: { width: window.innerWidth, height: window.innerHeight }, dimensions: readImageDimensions,
            prepare: async (url, stem, imageSize) => {
                if (isGlobalOssUploadEnabled()) {
                    const uploaded = await uploadBlobUrlToGlobalMaterialImage(url, `${stem}_${Date.now()}.png`);
                    if (uploaded) {
                        const patch = buildUrlOnlyNodePatch(uploaded, { hasCustomSize: true, imageSize });
                        return { content: patch.content || uploaded.displayUrl, settings: patch.settings ?? {} };
                    }
                }
                const local = await p.prepareLocal(url);
                const assetId = local.settingsExtras._assetId;
                return { content: local.url, settings: local.settingsExtras,
                    assetId: typeof assetId === 'string' && assetId ? assetId : undefined };
            },
        };
    }));
    useLayoutEffect(() => { active.current = true;
        return () => { active.current = false; life.current = {}; }; }, []);
    return command;
}
