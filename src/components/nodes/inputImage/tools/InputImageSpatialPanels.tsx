import type { ComponentProps } from 'react';
import { MultiAngleController } from '../../MultiAngleController';
import { MoveObjectPanel } from '../../MoveObjectPanel';
import { LightControlPanel } from '../../../UI/LightControlPanel';
import { PortraitTexturePanel } from '../../../UI/PortraitTexturePanel';
import { MoodAdjustPanel } from '../../../UI/MoodAdjustPanel';
import { PanoramaPanel } from '../../../UI/PanoramaPanel';

// Separate entry points preserve the existing sibling order and overlay stacking.
export function InputImageAnglePanel(props: ComponentProps<typeof MultiAngleController>) {
  if (!props.isOpen || !props.previewImageUrl) return null;
  return <div data-multi-angle-panel
    className={props.embedded ? 'nodrag nowheel pointer-events-auto relative' : 'nodrag nowheel pointer-events-auto absolute left-1/2 top-full z-50 mt-3 -translate-x-1/2'}
    onClick={event => event.stopPropagation()} onMouseDown={event => event.stopPropagation()}
    onPointerDown={event => event.stopPropagation()}>
    <MultiAngleController {...props} />
  </div>;
}

type MoveProps = Omit<ComponentProps<typeof MoveObjectPanel>, 'imageMimeType' | 'platformGroup' | 'initialJson'>;
export function InputImageMovePanel({ open, ...props }: MoveProps & { open: boolean }) {
  if (!open || !props.imageContent || props.naturalWidth <= 0) return null;
  const settings = props.sourceNode?.settings;
  return <MoveObjectPanel {...props} imageMimeType="image/png"
    platformGroup={typeof settings?.moveObjectPlatformGroup === 'string' ? settings.moveObjectPlatformGroup : ''}
    initialJson={typeof settings?.moveObjectData === 'string' ? settings.moveObjectData : undefined} />;
}

export function InputImageLightPanel({ open, ...props }: ComponentProps<typeof LightControlPanel> & { open: boolean }) {
  if (!open) return null;
  return <div className="absolute left-1/2 top-full z-50 mt-3 -translate-x-1/2"
    style={{ pointerEvents: 'auto' }} onClick={event => event.stopPropagation()}>
    <LightControlPanel {...props} />
  </div>;
}

export function InputImagePortraitTexturePanel({
  open,
  ...props
}: ComponentProps<typeof PortraitTexturePanel> & { open: boolean }) {
  if (!open) return null;
  return <div className="absolute left-1/2 top-full z-50 mt-3 -translate-x-1/2"
    style={{ pointerEvents: 'auto' }} onClick={event => event.stopPropagation()}>
    <PortraitTexturePanel {...props} />
  </div>;
}

export function InputImageMoodAdjustPanel({
  open,
  ...props
}: ComponentProps<typeof MoodAdjustPanel> & { open: boolean }) {
  if (!open) return null;
  return <div className="absolute left-1/2 top-full z-50 mt-3 -translate-x-1/2"
    style={{ pointerEvents: 'auto' }} onClick={event => event.stopPropagation()}>
    <MoodAdjustPanel {...props} />
  </div>;
}

export function InputImagePanoramaPanel({ open, ...props }: ComponentProps<typeof PanoramaPanel> & { open: boolean }) {
  return open ? <PanoramaPanel {...props} /> : null;
}
