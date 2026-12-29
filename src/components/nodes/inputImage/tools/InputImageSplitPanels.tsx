import type { ComponentProps } from 'react';
import type { CanvasNode } from '../../../../types';
import { GridSplitModal } from '../../../modals/GridSplitModal';
import { FreeSplitModal } from '../../../modals/FreeSplitModal';
import { ExpandModal } from '../../../modals/ExpandModal';

type SplitProps<T> = Pick<ComponentProps<typeof GridSplitModal>, 'imageUrl' | 'onClose'> & { open: boolean; onConfirm: T };
type ExpandProps = Omit<ComponentProps<typeof ExpandModal>, 'isOpen' | 'sourceNode' | 'nodes' | 'isDark'> & { open: boolean };

/** Each modal reads this node's current snapshot; it does not need the entire canvas graph. */
export function InputImageSplitPanels({ node, isDark, grid, free, expand }: {
  node: CanvasNode; isDark: boolean;
  grid: SplitProps<ComponentProps<typeof GridSplitModal>['onConfirm']>;
  free: SplitProps<ComponentProps<typeof FreeSplitModal>['onConfirm']>;
  expand?: ExpandProps;
}) {
  return <>
    {grid.open && grid.imageUrl && <GridSplitModal isOpen sourceNode={node} isDark={isDark}
      imageUrl={grid.imageUrl} onClose={grid.onClose} onConfirm={grid.onConfirm} />}
    {free.open && free.imageUrl && <FreeSplitModal isOpen sourceNode={node} isDark={isDark}
      imageUrl={free.imageUrl} onClose={free.onClose} onConfirm={free.onConfirm} />}
    {expand?.open && expand.imageUrl && <ExpandModal {...expand} isOpen sourceNode={node} isDark={isDark} />}
  </>;
}
