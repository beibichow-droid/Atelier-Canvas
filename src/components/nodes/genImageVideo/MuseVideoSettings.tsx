export function MuseVideoSettings({ settings, onChange }: {
    settings: Record<string, unknown>;
    onChange: (settings: Record<string, unknown>) => void;
}) {
    return <section className="qiaodoumayi-muse-video-settings grid grid-cols-2 gap-x-3 gap-y-3 pt-3 text-xs" aria-label="Muse 附加参数">
        {([
            ['museVideoCameraMovement', '镜头运动'],
            ['museVideoStyle', '风格'],
            ['museVideoSeed', '随机种子（整数）'],
            ['ratio', '自定义宽高比'],
        ] as const).map(([key, label]) => <label key={key} className="flex min-w-0 flex-col gap-1.5">
            <span className="qiaodoumayi-gen-popover-label !m-0 whitespace-nowrap">{label}</span>
            <input aria-label={label} className="w-full min-w-0 rounded-lg px-3 py-2.5 outline-none focus:ring-1 focus:ring-zinc-500"
                style={{ background: 'var(--size-ratio-track)', color: 'var(--size-ratio-selected-text)' }}
                placeholder={key === 'ratio' ? '例如 9:16' : '选填'}
                value={String(settings[key] ?? '')}
                onChange={event => onChange({ ...settings, [key]: event.target.value })} />
        </label>)}
        <label className="col-span-2 flex min-w-0 flex-col gap-1.5">
            <span className="qiaodoumayi-gen-popover-label !m-0">负向提示词</span>
            <textarea aria-label="负向提示词" rows={2} placeholder="不希望出现的内容（选填）"
                className="w-full min-w-0 resize-y rounded-lg px-3 py-2.5 outline-none focus:ring-1 focus:ring-zinc-500"
                style={{ background: 'var(--size-ratio-track)', color: 'var(--size-ratio-selected-text)' }}
                value={String(settings.museVideoNegativePrompt ?? '')}
                onChange={event => onChange({ ...settings, museVideoNegativePrompt: event.target.value })} />
        </label>
    </section>;
}
