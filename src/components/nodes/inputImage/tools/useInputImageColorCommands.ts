import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { contentStore } from '../../../../utils/contentStore';
import { persistColorAdjustResultToLocalCache } from '../../../../utils/colorAdjustLocalCache';
import { persistLutColorResultToLocalCache } from '../../../../utils/lutColorLocalCache';
import { resolveInputImageNodeContentForCrop } from '../../../../utils/globalOssMaterial';
import { thumbnailStore } from '../../../../utils/thumbnailStore';
import { generateId } from '../../../../utils/helpers';
import { logger } from '../../../../utils/logger';
import { createInputImageColorCommands, type InputImageColorIO, type InputImageColorPorts } from './inputImageColorCommands';
export type { InputImageColorResult } from './inputImageColorCommands';

const defaultIO: InputImageColorIO = {
    store: url => contentStore.storeImageUrlAsRef(url),
    persist: (kind, id, url) => kind === 'color' ? persistColorAdjustResultToLocalCache(id, url) : persistLutColorResultToLocalCache(id, url),
    original: resolveInputImageNodeContentForCrop,
    thumbnail: (id, url) => thumbnailStore.storeWithThumbnails(id, url),
    resultId: () => `lut_result_${generateId()}`,
    release: url => { if (url.startsWith('blob:')) URL.revokeObjectURL(url); },
    warn: (message, error) => logger.warn(`[InputImageNode] ${message}:`, error),
};

export function useInputImageColorCommands(ports: InputImageColorPorts, io: InputImageColorIO = defaultIO) {
    const scope = useMemo(() => ({}), [ports.mediaCommands, ports.colorOpen, ports.lutOpen]);
    const latest = useRef({ ...ports, scope });
    const [commands] = useState(() => createInputImageColorCommands(() => latest.current, io));
    // Each render owns its capture. Layout runs after the media hook activates its lifetime,
    // including StrictMode replay; an old panel callback can never switch to a newer source.
    let captured: ReturnType<typeof commands.capture> | undefined;
    useLayoutEffect(() => {
        latest.current = { ...ports, scope };
        captured = commands.capture(ports.node, ports.sources, scope);
    });
    return {
        onColorApply: (...args: Parameters<ReturnType<typeof commands.capture>['onColorApply']>) => captured?.onColorApply(...args) ?? Promise.resolve(),
        onLutApply: (...args: Parameters<ReturnType<typeof commands.capture>['onLutApply']>) => captured?.onLutApply(...args) ?? Promise.resolve(),
        onColorClose: (...args: Parameters<ReturnType<typeof commands.capture>['onColorClose']>) => captured?.onColorClose(...args),
        onLutClose: (...args: Parameters<ReturnType<typeof commands.capture>['onLutClose']>) => captured?.onLutClose(...args),
    };
}
