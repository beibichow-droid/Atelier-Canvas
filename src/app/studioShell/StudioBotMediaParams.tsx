import { useEffect, useState } from 'react';
import { apiConfigManager } from '../../config/api.manager';
import { currentHarnessImagePrefs } from './studioHarnessImages';
import { BOT_AI, botValueLabel, imageParamChoices, videoParamChoices, type BotMediaPatch } from './botMediaParams';
import { StudioBotSelect } from './StudioBotSelect';

function selectedModel(kind: 'image' | 'video', id: string | undefined) {
    const models = apiConfigManager.getConfigsByType(kind === 'image' ? 'Image' : 'Video');
    if (id && id !== 'auto') return models.find(model => model.id === id);
    if (kind === 'image' && !id) {
        const inherited = currentHarnessImagePrefs();
        if (!inherited.auto) return models.find(model => model.id === inherited.modelId);
    }
    return undefined;
}

function ParamRow({ label, value, choices, disabled, onSelect }: {
    label: string;
    value: string;
    choices: string[];
    disabled?: boolean;
    onSelect: (value: string) => void;
}) {
    return <div className="harness-image-setting studio-bot-card-param">
        <span>{label}</span>
        <StudioBotSelect label={label} disabled={disabled} value={value} menuAlign="end" onSelect={onSelect} className="studio-bot-card-param-select" options={choices.map(item => ({ value: item, label: botValueLabel(item) }))} />
    </div>;
}

export function StudioBotMediaParams({ value, disabled, onChange, kinds = ['image', 'video'] }: {
    value: BotMediaPatch;
    disabled?: boolean;
    onChange: (patch: BotMediaPatch) => void;
    kinds?: Array<'image' | 'video'>;
}) {
    const [, refresh] = useState(0);
    useEffect(() => apiConfigManager.subscribe(() => refresh(version => version + 1)), []);
    const image = kinds.includes('image') ? imageParamChoices(selectedModel('image', value.imageModelId)) : null;
    const video = kinds.includes('video') ? videoParamChoices(selectedModel('video', value.videoModelId), value.videoResolution, value.videoDuration) : null;
    return <>
        {image && <>
            <ParamRow label="比例" disabled={disabled} value={value.imageRatio || BOT_AI} choices={image.ratios} onSelect={imageRatio => onChange({ imageRatio })} />
            <ParamRow label="分辨率" disabled={disabled} value={value.imageResolution || BOT_AI} choices={image.resolutions} onSelect={imageResolution => onChange({ imageResolution })} />
        </>}
        {video?.showDuration && <ParamRow label="时长" disabled={disabled} value={value.videoDuration || BOT_AI} choices={video.durations} onSelect={videoDuration => onChange({ videoDuration })} />}
        {video?.showResolution && <ParamRow label="分辨率" disabled={disabled} value={value.videoResolution || BOT_AI} choices={video.resolutions} onSelect={videoResolution => onChange({ videoResolution })} />}
    </>;
}
