import type { ApiConfig } from '../../../config/api.types';
import { DEFAULT_API_CONFIGS, getRatiosForModel, getResolutionsForModel, getDurationsForModel } from '../../../config/api.constants';
import { suggestCanvasUiTemplate } from '../../../config/customModelTemplates';
import type { CustomModelSelectState } from './CustomModelSelect';
import { CanvasModelMappingSelect } from './CanvasModelMappingSelect';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';
import { GPT_IMAGE_2_RESOLUTION_CHOICES_WITH_CUSTOM, isGptImage2OfficialSizeUiModel } from '../../../utils/gptImage2OfficialSize';


export function CanvasModelMappingFields({ config, dropdown, update }: { config: ApiConfig; dropdown: CustomModelSelectState; update: (patch: Partial<ApiConfig>) => void }) {
    useUiLanguage();
    const templates = DEFAULT_API_CONFIGS.filter((c) => c.type === config.type && !c.isCustom);
    const suggested = suggestCanvasUiTemplate(config.modelName, config.type, templates);
    const selected = config.canvasUiTemplateId ?? config.templateId ?? '';
    const resolutionModel = config.customProtocol ? selected : config.templateId || '';
    const resolutionOptions = isGptImage2OfficialSizeUiModel(resolutionModel)
        ? [...GPT_IMAGE_2_RESOLUTION_CHOICES_WITH_CUSTOM]
        : resolutionModel ? getResolutionsForModel(resolutionModel) : [];
    const enabledResolutions = config.resolutions?.length ? config.resolutions : resolutionOptions;
    const resolutionLabel = (value: string) => value.toLowerCase() === 'auto' ? tUi('自适应')
        : value.toLowerCase() === 'custom' ? tUi('自定义尺寸') : value.toUpperCase();
    const apply = (id: string) => update({ canvasUiTemplateId: id,
        ...(config.customProtocol && !config.discoveredMetadata?.schema ? {
            ratios: id ? getRatiosForModel(id) : ['1:1', '16:9', '9:16'],
            resolutions: id ? getResolutionsForModel(id) : [],
            durations: config.type === 'Video' && id ? getDurationsForModel(id) : undefined,
        } : {}) });
    return <div className="space-y-2 text-sm">
        <span>{tUi("画布参数映射")}</span>
        <CanvasModelMappingSelect dropdown={dropdown} value={selected} onSelect={apply} templates={templates} />
        <p className="text-xs opacity-65">{tUi("复用比例、分辨率、时长及画质控件；视频模式、音频和扩写开关按接口示例中的字段显示。模型 ID、提交和查询地址保持你的配置。")}</p>
        {suggested && selected !== suggested && <button type="button" className="text-xs underline" onClick={() => apply(suggested)}>{tUi("按名称推荐：")}{templates.find((c) => c.id === suggested)?.provider}</button>}
        {config.type === 'Image' && <fieldset className="space-y-2 pt-3">
            <legend className="pt-3 font-medium">{tUi('可选分辨率')}</legend>
            {resolutionOptions.length > 0 ? <>
                <div className="flex flex-wrap gap-2">
                    {[...new Set([...resolutionOptions, ...(config.resolutions || []).filter(value => !resolutionOptions.some(option => option.toLowerCase() === value.toLowerCase()))])].map(value => {
                        const checked = enabledResolutions.some(option => option.toLowerCase() === value.toLowerCase());
                        return <label key={value} className="inline-flex items-center gap-2 rounded-lg border border-zinc-500/30 px-3 py-2">
                            <input type="checkbox" checked={checked} disabled={checked && enabledResolutions.length === 1}
                                onChange={event => update({ resolutions: event.target.checked ? [...enabledResolutions, value]
                                    : enabledResolutions.filter(option => option.toLowerCase() !== value.toLowerCase()) })} />
                            {resolutionLabel(value)}
                        </label>;
                    })}
                </div>
                <p className="text-xs opacity-65">{tUi('勾选后，画布中只显示这些分辨率；至少保留一项。')}</p>
                <button type="button" className="text-xs underline" onClick={() => update({ resolutions: [] })}>{tUi('恢复模板默认')}</button>
            </> : !config.customProtocol && <p className="text-xs opacity-65">{tUi('当前接口模板不提供独立分辨率选项。')}</p>}
            {config.customProtocol && <label className="block space-y-1 text-sm">
                <span>{tUi('服务商分辨率选项（逗号分隔）')}</span>
                <input key={config.resolutions?.join(',')} aria-label={tUi('服务商分辨率选项（逗号分隔）')}
                    className={`w-full rounded-lg border px-3 py-2 text-sm ${dropdown.isDark ? 'border-zinc-700 bg-zinc-900 text-zinc-100' : 'border-zinc-300 bg-white text-zinc-900'}`}
                    defaultValue={config.resolutions?.join(', ') || ''} placeholder="1k, 2k, 4k"
                    onBlur={event => update({ resolutions: [...new Set(event.target.value.split(/[,，\s]+/).filter(Boolean))] })} />
                <small className="block opacity-65">{tUi('按服务商实际支持填写；留空沿用所选模型的默认选项。')}</small>
            </label>}
        </fieldset>}
    </div>;
}
