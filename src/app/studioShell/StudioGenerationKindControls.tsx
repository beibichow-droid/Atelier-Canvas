import type { Dispatch, SetStateAction } from 'react';
import type { ApiConfig } from '../../config/api.types';
import { NodeParamDropdown } from '../../components/UI/NodeParamDropdown';
import type { ChatModelDropdownActive } from '../../components/UI/ChatModelDropdown';
import { MUSIC_LYRIC_MODE_OPTIONS, type MusicLyricMode } from '../../utils/audioNodeScene';
import { isElevenlabsMusicFalModel } from '../../utils/elevenlabsMusicFal';
import {
    listHunyuan3dGenerateVariants,
    showsHunyuan3dGenerateVariant,
    showsThreeDInputImageType,
    showsThreeDMaterial,
    THREE_D_INPUT_IMAGE_TYPES,
    THREE_D_MATERIALS,
} from '../../features/threeD/threeDModel';
import { GEMINI_WEB_MUSIC_MODEL, geminiMusicControls } from '../../config/geminiWebMusic';
import { STUDIO_MUSIC_STYLE_OPTIONS, studioMusicHidesStyle, type StudioGenerationDraft } from './studioGeneration';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const MUSIC_LENGTH_CHOICES = [30, 60, 120, 180];

export function StudioGenerationKindControls({ draft, model, models, activeDropdown, setActiveDropdown, onChange, onSelectModel, isDark }: {
    draft: StudioGenerationDraft;
    model?: ApiConfig;
    models: ApiConfig[];
    activeDropdown: ChatModelDropdownActive;
    setActiveDropdown: Dispatch<SetStateAction<ChatModelDropdownActive>>;
    onChange: (patch: Partial<StudioGenerationDraft>) => void;
    onSelectModel: (model: ApiConfig) => void;
    isDark: boolean;
}) {
    useUiLanguage();
    if (!model || (draft.kind !== 'music' && draft.kind !== '3d')) return null;
    const menu = (type: string, value: string, options: Array<{ value: string; label: string }>, onSelect: (value: string) => void, label: string) => (
        <NodeParamDropdown
            scopeId="studio-generation"
            dropdownType={type}
            value={value}
            options={options}
            isDark={isDark}
            activeDropdown={activeDropdown}
            setActiveDropdown={setActiveDropdown}
            onSelect={onSelect}
            ariaLabel={label}
            menuPlacement="above"
            buttonVariant="bare"
            menuClassName="sg-popup"
            maxMenuHeight={280}
            className="sg-kind-picker"
        />
    );
    if (draft.kind === '3d') {
        const variants = showsHunyuan3dGenerateVariant(model.id)
            ? listHunyuan3dGenerateVariants({ currentModel: model.id, apiConfigs: models }).filter(item => item.id === model.id || models.some(entry => entry.id === item.id))
            : [];
        const showMaterial = showsThreeDMaterial(model.id);
        const showInput = showsThreeDInputImageType(model.id);
        if (!variants.length && !showMaterial && !showInput) return null;
        return <div className="sg-kind-controls" role="group" aria-label={tUi("3D 生成参数")}>
            {variants.length > 1 && menu('3d-variant', model.id, variants.map(item => ({ value: item.id, label: item.label })), id => {
                const next = models.find(item => item.id === id);
                if (next) onSelectModel(next);
            }, '混元档位')}
            {showMaterial && menu('3d-material', draft.threeDMaterial, THREE_D_MATERIALS.map(item => ({ value: item.id, label: item.label })), value => onChange({ threeDMaterial: value as StudioGenerationDraft['threeDMaterial'] }), '材质')}
            {showInput && menu('3d-input', draft.threeDInputImageType, THREE_D_INPUT_IMAGE_TYPES.map(item => ({ value: item.id, label: item.label })), value => onChange({ threeDInputImageType: value as StudioGenerationDraft['threeDInputImageType'] }), '输入图类型')}
        </div>;
    }
    if (model.id === GEMINI_WEB_MUSIC_MODEL) return <div className="sg-kind-controls" role="group" aria-label={tUi("音乐生成参数")}>
        {geminiMusicControls.map(({ key, label, options }) => <span key={key}>{menu(key, draft[key] || options[0][0], options.map(([value]) => ({ value, label: value === '自定义' ? label + ' · 自定义' : value })), value => onChange({ [key]: value }), label)}</span>)}
    </div>;
    const hideStyle = studioMusicHidesStyle(model.id);
    const lyricOptions = MUSIC_LYRIC_MODE_OPTIONS.filter(item =>
        !isElevenlabsMusicFalModel(model.id) || item.id !== 'custom',
    );
    const styleValue = draft.musicStyleCustom ? '__custom__' : draft.musicTags;
    const styleOptions = [
        { value: '', label: '请选择风格' },
        ...STUDIO_MUSIC_STYLE_OPTIONS.map(item => ({ value: item.value, label: item.label })),
        { value: '__custom__', label: '自定义' },
    ];
    return <div className="sg-kind-controls" role="group" aria-label={tUi("音乐生成参数")}>
        {menu('music-lyric', draft.lyricMode, lyricOptions.map(item => ({ value: item.id, label: item.label })), value => onChange({ lyricMode: value as MusicLyricMode }), '歌词模式')}
        {!hideStyle && draft.lyricMode !== 'auto' && menu('music-style', styleValue, styleOptions, value => {
            if (value === '__custom__') onChange({ musicStyleCustom: true, musicTags: STUDIO_MUSIC_STYLE_OPTIONS.some(item => item.value === draft.musicTags) ? '' : draft.musicTags });
            else onChange({ musicStyleCustom: false, musicTags: value });
        }, '音乐风格')}
        {!hideStyle && draft.lyricMode !== 'auto' && draft.musicStyleCustom && <input className="sg-kind-input" aria-label={tUi("自定义风格")} placeholder={tUi("例如 pop, electronic")} value={draft.musicTags} onChange={event => onChange({ musicTags: event.target.value, musicStyleCustom: true })} />}
        {!hideStyle && draft.lyricMode !== 'auto' && <input className="sg-kind-input" aria-label={tUi("音乐标题")} placeholder={tUi("标题（可选）")} value={draft.musicTitle} onChange={event => onChange({ musicTitle: event.target.value })} />}
        {isElevenlabsMusicFalModel(model.id) && menu('music-length', draft.musicLengthSec ? String(draft.musicLengthSec) : '', [{ value: '', label: '自动' }, ...MUSIC_LENGTH_CHOICES.map(sec => ({ value: String(sec), label: `${sec}s` }))], value => onChange({ musicLengthSec: value ? Number(value) : null }), '音乐时长')}
    </div>;
}
