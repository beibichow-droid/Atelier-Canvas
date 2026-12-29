import { useEffect, useLayoutEffect, useRef } from 'react';
import type { RefObject } from 'react';
import type { ContextMenuState } from '../../types';
import { bindConnectionBoundary } from './connectionBoundary';

export function useConnectionBoundary(active: boolean, canvas: RefObject<HTMLElement>,
  menu: Pick<ContextMenuState, 'visible' | 'sourceNodeId' | 'targetNodeId' | 'sourceNodeIds' | 'stickyConnectionMenu'>,
  cancel: () => void) {
  const latest = useRef({ menu, cancel });
  useLayoutEffect(() => { latest.current = { menu, cancel }; }, [menu, cancel]);
  useEffect(() => {
    if (!active) return;
    return bindConnectionBoundary({ window, document,
      bounds: () => canvas.current?.getBoundingClientRect(),
      stickyMenu: () => {
        const current = latest.current.menu;
        return Boolean(current.visible && (current.sourceNodeId || current.targetNodeId || current.sourceNodeIds?.length) && current.stickyConnectionMenu);
      },
      cancel: () => latest.current.cancel(),
    });
  }, [active, canvas]);
}
