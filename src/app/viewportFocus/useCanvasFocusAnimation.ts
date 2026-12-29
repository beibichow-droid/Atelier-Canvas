import { useLayoutEffect, useRef, useState } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { ViewState } from '../../types';
import type { GenerationDocumentSession } from '../generation/generationDocumentSession';
import { setProgrammaticViewportInterrupt } from '../../utils/canvasDragState';
import { createCanvasFocusAnimation } from './createCanvasFocusAnimation';

export function useCanvasFocusAnimation(ports: { document: GenerationDocumentSession;
    viewRef: MutableRefObject<ViewState>; setView: Dispatch<SetStateAction<ViewState>> }) {
    const latest = useRef(ports); latest.current = ports;
    const [animation] = useState(() => createCanvasFocusAnimation(() => ({ ...latest.current, view: latest.current.viewRef,
        now: () => performance.now(), request: callback => requestAnimationFrame(callback), cancel: id => cancelAnimationFrame(id) })));
    useLayoutEffect(() => {
        animation.activate();
        const off = ports.document.subscribe(animation.cancel);
        setProgrammaticViewportInterrupt(() => animation.cancel());
        return () => {
            setProgrammaticViewportInterrupt(null);
            off();
            animation.dispose();
        };
    }, [animation, ports.document]);
    return animation;
}
