import { useState } from 'react';
import { METASO_HAPPYWAN_MODEL } from '../../config/api.constants';
import type { NodeSettings } from '../../types';
import { getMetasoTailFrameUrl, resolveMetasoH3Connection } from '../../hooks/useGeneration/metasoH3Service';
import { downloadBlob } from '../../utils/copyImageToClipboard';
import { saveModelSettings } from '../../utils/modelSettingsMemory';
import { downloadWithFallback } from '../../utils/tauriDownloader';
import { MetasoBalanceButton } from './MetasoBalanceButton';
import { GenSlidingSegmentedRow } from './SlidingSegmentedRow';

export function MetasoHappyWanSettings({ settings, isDark, onChange }: {
    settings: NodeSettings; isDark: boolean; onChange: (settings: NodeSettings) => void;
}) {
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const taskId = settings.metasoTailFrameTaskId;
    const downloadFrame = async () => {
        if (!taskId || loading) return;
        setLoading(true);
        setError('');
        try {
            const connection = resolveMetasoH3Connection(settings, METASO_HAPPYWAN_MODEL.id);
            const url = await getMetasoTailFrameUrl(connection, taskId);
            downloadBlob(await downloadWithFallback(url), `HappyWan-${taskId}.jpg`);
        } catch (e) {
            setError((e as Error).message);
        } finally {
            setLoading(false);
        }
    };
    const toggle = (field: 'wanWatermark' | 'metasoGenerateTailFrame', label: string) => (
        <div className="qiaodoumayi-gen-size-section min-w-0">
            <div className="qiaodoumayi-gen-popover-label">{label}</div>
            <GenSlidingSegmentedRow isDark={isDark} ariaLabel={label}
                options={[{ value: 'on', label: '开启' }, { value: 'off', label: '关闭' }]}
                selected={settings[field] ? 'on' : 'off'}
                onSelect={value => {
                    const patch = { [field]: value === 'on' };
                    onChange({ ...settings, ...patch });
                    saveModelSettings(METASO_HAPPYWAN_MODEL.id, patch);
                }} />
        </div>
    );
    return <div className="qiaodoumayi-metaso-happywan-settings mt-3 space-y-3" onMouseDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()}>
        <div className="grid grid-cols-2 gap-3">
            {toggle('wanWatermark', 'AIGC 水印')}
            {toggle('metasoGenerateTailFrame', '额外生成尾帧')}
        </div>
        <label className="flex items-center gap-3">
            <span className="qiaodoumayi-gen-popover-label !mb-0">随机种子</span>
            <input className={`min-w-0 flex-1 rounded-xl border px-3 py-1.5 text-[11px] outline-none ${isDark ? 'border-white/10 bg-black/20 text-zinc-200' : 'border-black/10 bg-white text-zinc-800'}`}
                inputMode="numeric" placeholder="留空随机 · 0–2147483647" value={String(settings.seed ?? '')}
                onChange={e => {
                    const value = e.target.value;
                    if (/^\d*$/.test(value) && Number(value) <= 2147483647) {
                        onChange({ ...settings, seed: value ? Number(value) : undefined });
                    }
                }} />
        </label>
        {taskId && <button type="button" className="text-[11px] underline underline-offset-4" disabled={loading} onClick={() => void downloadFrame()}>
            {loading ? '下载中…' : '下载上次生成的尾帧 · JPEG'}
        </button>}
        {error && <p role="alert" className="text-[11px] text-red-400">{error}</p>}
        <MetasoBalanceButton settings={settings} modelId={METASO_HAPPYWAN_MODEL.id} />
    </div>;
}
