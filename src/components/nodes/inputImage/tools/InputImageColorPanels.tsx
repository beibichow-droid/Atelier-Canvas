import type { ComponentProps } from 'react';
import { ColorAdjustPanel } from '../../../UI/ColorAdjustPanel';
import { LutColorPanel } from '../../../UI/LutColorPanel';
import type { CanvasNode } from '../../../../types';
import type { ColorAdjustParams } from '../../../../utils/colorAdjustProcessor';
import type { LutColorState } from '../../../../utils/lutProcessor';

type ColorActions = Pick<ComponentProps<typeof ColorAdjustPanel>, 'onClose' | 'onApply' | 'onParamsChange'>;
type LutActions = Pick<ComponentProps<typeof LutColorPanel>, 'onClose' | 'onApply' | 'onApplyVideo'>;

/** Presentation only; resource loading and document commands are owned outside the panels. */
export function InputImageColorPanels({ isDark, settings, color, lut }: {
  isDark: boolean; settings: CanvasNode['settings'];
  color: ColorActions & { open: boolean; url: string; loading: boolean };
  lut: LutActions & { open: boolean; urls: string[]; loading: boolean };
}) {
  return <>
    {color.open && <ColorAdjustPanel imageContent={color.url} isDark={isDark} imageLoading={color.loading}
      savedParams={(settings?.colorAdjustDraft as ColorAdjustParams) ?? (settings?.colorAdjust as ColorAdjustParams) ?? {}}
      onParamsChange={color.onParamsChange} onClose={color.onClose} onApply={color.onApply} />}
    {lut.open && <LutColorPanel imageUrls={lut.urls} isDark={isDark} imageLoading={lut.loading}
      savedState={(settings?.lutColorDraft as LutColorState) ?? (settings?.lutColor as LutColorState)}
      onClose={lut.onClose} onApply={lut.onApply} onApplyVideo={lut.onApplyVideo} />}
  </>;
}
