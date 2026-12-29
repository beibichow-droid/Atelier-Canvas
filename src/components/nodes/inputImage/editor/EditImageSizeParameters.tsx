import React, { type ComponentProps } from 'react';
import { GptImage2SizeControls } from '../../GptImage2SizeControls';
import { GenRatioResolutionPopover } from '../../../UI/GenRatioResolutionPopover';

type Menu = Pick<ComponentProps<typeof GenRatioResolutionPopover>, 'nodeId' | 'isDark' | 'activeDropdown' | 'setActiveDropdown'>;
type Props = Omit<Menu, 'setActiveDropdown'> & { setActiveDropdown?: Menu['setActiveDropdown'];
    officialSize: boolean; modelId: string; settings: Record<string, unknown>;
    ratio: string; resolution: string; ratios: string[]; resolutions: string[];
    onPatch: (patch: Record<string, unknown>) => void; onRemember: (patch: Record<string, unknown>) => void };
/** Parameter display only; the owner applies settings patches to its document. */
export function EditImageSizeParameters({ nodeId, isDark, activeDropdown, setActiveDropdown, officialSize,
    modelId, settings, ratio, resolution, ratios, resolutions, onPatch, onRemember }: Props) {
    return <div className="qiaodoumayi-gen-size-beside-model shrink-0 flex items-center gap-1 overflow-visible">
        <span className="qiaodoumayi-gen-model-size-divider" aria-hidden />
        {setActiveDropdown ? officialSize ? <GptImage2SizeControls variant="dropdown" nodeId={nodeId} isDark={isDark}
            currentModel={modelId} settings={settings} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown}
            onApply={patch => { onPatch(patch); if (patch.gptImage2Resolution !== 'custom') setActiveDropdown(null); }}
            onSaveModelMemory={onRemember} /> : <GenRatioResolutionPopover nodeId={nodeId} isDark={isDark} dropdownType="edit-ratio"
                activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} selectedRatio={ratio || 'Auto'} ratioOptions={ratios}
                resolutionOptions={resolutions} selectedResolution={resolution}
                onSelectRatio={value => { onPatch({ ratio: value }); onRemember({ aspectRatio: value }); }}
                onSelectResolution={value => { onPatch({ resolution: value }); onRemember({ resolution: value }); }} /> : null}
    </div>;
}
