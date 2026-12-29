import React from 'react';
import { FeatureModeRow, FeatureMoreSection, FeatureToggleRow } from '../canvasFeatureRows';
import {
    applyInteractionPreset,
    getCanvasInteractionBindings,
    patchInteractionBinding,
    setCanvasInteractionBindings,
    useCanvasInteractionBindings,
    type CanvasInteractionPreset,
} from '../../../app/canvasInteraction/canvasInteractionProfile';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';
import { MODEL_CHANNEL_STYLE_OPTIONS, setModelChannelStyle, useModelChannelStyle, type ModelChannelStyle } from '../../../utils/modelChannelStyle';

const PRESET_OPTIONS = [
    { id: 'atelier', label: '当前画布' },
    { id: 'jimeng', label: '经典' },
    { id: 'custom', label: '自定义' },
] as const;

export const CanvasFeatureInteractionPane: React.FC = () => {
    useUiLanguage();
    const bindings = useCanvasInteractionBindings();
    const channelStyle = useModelChannelStyle();
    const choosePreset = (id: string) => {
        setCanvasInteractionBindings(applyInteractionPreset(
            getCanvasInteractionBindings(),
            id as CanvasInteractionPreset,
        ));
    };
    const patch = <K extends 'blankDrag' | 'modifierMarquee' | 'wheel' | 'ctrlWheelZoom' | 'shiftWheelPanX' | 'rightDrag' | 'spaceHand'>(
        key: K,
        value: (typeof bindings)[K],
    ) => {
        setCanvasInteractionBindings(patchInteractionBinding(getCanvasInteractionBindings(), key, value));
    };

    const bindingSummary = [
        `${tUi('左键')} ${tUi(bindings.blankDrag === 'pan' ? '平移' : '框选')}`,
        `${tUi('滚轮')} ${tUi(bindings.wheel === 'zoom' ? '缩放' : '平移')}`,
        `${tUi('右键')} ${tUi(bindings.rightDrag === 'pan' ? '拖动平移' : '仅菜单')}`,
    ].join(' · ');

    return (
        <div className="space-y-6">
            <FeatureModeRow
                title={tUi("交互方案")}
                description={tUi("切换键鼠方案，单项修改自动转为自定义。")}
                value={bindings.preset}
                options={PRESET_OPTIONS.map((option) => ({ id: option.id, label: tUi(option.label) }))}
                onChange={choosePreset}
            />
            <FeatureModeRow
                title={tUi("渠道选择样式")}
                description={tUi("切换模型下拉菜单布局。")}
                value={channelStyle}
                options={MODEL_CHANNEL_STYLE_OPTIONS.map((option) => ({
                    id: option.id,
                    label: tUi(option.label),
                }))}
                onChange={(id) => setModelChannelStyle(id as ModelChannelStyle)}
            />
            <FeatureMoreSection
                key={bindings.preset === 'custom' ? 'custom' : 'preset'}
                title={tUi("自定义按键与手势")}
                summary={bindingSummary}
                defaultOpen={bindings.preset === 'custom'}
            >
                <FeatureModeRow
                    title={tUi("空白左键拖动")}
                    description={tUi("空白处左键拖动行为。")}
                    value={bindings.blankDrag}
                    options={[
                        { id: 'pan', label: tUi("平移画布") },
                        { id: 'marquee', label: tUi("框选") },
                    ]}
                    onChange={(id) => patch('blankDrag', id as 'pan' | 'marquee')}
                />
                <FeatureToggleRow
                    title={tUi("Ctrl / ⌘ 框选")}
                    description={tUi("平移模式下按住改为框选。")}
                    checked={bindings.modifierMarquee}
                    onToggle={() => patch('modifierMarquee', !bindings.modifierMarquee)}
                />
                <FeatureModeRow
                    title={tUi("滚轮")}
                    description={tUi("双指捏合始终缩放。")}
                    value={bindings.wheel}
                    options={[
                        { id: 'zoom', label: tUi("缩放") },
                        { id: 'pan', label: tUi("平移") },
                    ]}
                    onChange={(id) => patch('wheel', id as 'zoom' | 'pan')}
                />
                <FeatureToggleRow
                    title={tUi("Ctrl / ⌘ 滚轮缩放")}
                    description={tUi("平移模式下按住改为缩放。")}
                    checked={bindings.ctrlWheelZoom}
                    onToggle={() => patch('ctrlWheelZoom', !bindings.ctrlWheelZoom)}
                />
                <FeatureToggleRow
                    title={tUi("Shift 横向平移")}
                    description={tUi("平移模式下按住左右滚动。")}
                    checked={bindings.shiftWheelPanX}
                    onToggle={() => patch('shiftWheelPanX', !bindings.shiftWheelPanX)}
                />
                <FeatureModeRow
                    title={tUi("右键拖动")}
                    description={tUi("轻点仍弹出右键菜单。")}
                    value={bindings.rightDrag}
                    options={[
                        { id: 'menu', label: tUi("仅右键") },
                        { id: 'pan', label: tUi("拖动平移") },
                    ]}
                    onChange={(id) => patch('rightDrag', id as 'menu' | 'pan')}
                />
                <FeatureModeRow
                    title={tUi("空格")}
                    description={tUi("按住配合左键平移（占用视频播放键）。")}
                    value={bindings.spaceHand}
                    options={[
                        { id: 'off', label: tUi("播放") },
                        { id: 'pan', label: tUi("临时平移") },
                    ]}
                    onChange={(id) => patch('spaceHand', id as 'off' | 'pan')}
                />
            </FeatureMoreSection>
        </div>
    );
};
