import { useEffect, useState } from 'react';
import { Upload, X } from 'lucide-react';
import { SettingsSlimRange } from '../../components/settings/SettingsSlimRange';
import { tUi } from '../../i18n/uiLanguage';
import type { PatternField, PatternGenerator, PatternState } from './engine';
import PatternSelect from './PatternSelect';

function ColorInput({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
    const [draft, setDraft] = useState(value);
    useEffect(() => setDraft(value), [value]);
    const hex = /^#[a-f\d]{3}$/i.test(value) ? `#${value.slice(1).split('').map(c => c + c).join('')}` : value;
    return <div className="pt-color"><input type="color" aria-label={label} value={/^#[a-f\d]{6}$/i.test(hex) ? hex : '#aaaaaa'} onChange={e => onChange(e.target.value)} /><input className="pt-input" aria-label={`${label} HEX`} value={draft} maxLength={9} onChange={e => { setDraft(e.target.value); if (/^#(?:[a-f\d]{3}|[a-f\d]{6}|[a-f\d]{8})$/i.test(e.target.value)) onChange(e.target.value); }} onBlur={() => setDraft(value)} /></div>;
}

export default function PatternControls({ generator, state, disabled, onChange, onAction, onImage }: {
    generator: PatternGenerator; state: PatternState; disabled: boolean;
    onChange: (field: PatternField, value: unknown) => void;
    onAction: (field: PatternField) => void;
    onImage: (field: PatternField, file: File | null) => void;
}) {
    const groups = [{ title: '画面背景', fields: [
        { key: '__transparent', type: 'switch' as const, label: '透明底' },
        ...(!state.__transparent ? [{ key: '__background', type: 'color' as const, label: '预览底色' }] : []),
        { type: 'note' as const, text: 'PNG 下载、保存和发送到画布均为透明底；SVG 使用当前背景。' },
    ] }, ...generator.groups];
    const fieldControl = (field: PatternField, index: number) => {
        if (field.visible && !field.visible(state)) return null;
        const key = field.key || `note-${index}`;
        const label = tUi(field.label || '');
        const raw = generator.readField ? generator.readField(state, key) : state[key];
        const value = field._oneBased ? Number(raw ?? 0) + 1 : raw;
        const max = field._oneBased && Array.isArray(state.layers) ? Math.max(1, state.layers.length) : field.max;
        const change = (next: unknown) => onChange({ ...field, max }, next);
        if (field.type === 'note') return field.text ? <p className="pt-note" key={key}>{tUi(field.text)}</p> : null;
        if (field.type === 'divider') return <h4 key={key}>{label}</h4>;
        if (field.type === 'button') return <button type="button" key={key} className="pt-field-action" onClick={() => onAction(field)}>{label}</button>;
        if (field.type === 'switch') return <label className="pt-switch" key={key}><span>{label}</span><input type="checkbox" role="switch" checked={!!raw} onChange={e => change(e.target.checked)} /><span className="pt-switch-track" aria-hidden /></label>;
        return <div className={`pt-field pt-field--${field.type}`} key={key}>
            <label htmlFor={`pt-${key}`}>{label}</label>
            {field.type === 'range' || field.type === 'number' ? <div className="pt-range">
                {field.type === 'range' && <SettingsSlimRange min={field.min ?? 0} max={max ?? 100} step={field.step ?? 1} value={Number(value ?? field.min ?? 0)} ariaLabel={label} onChange={change} />}
                <input id={`pt-${key}`} className="pt-input pt-number" aria-label={tUi('{0}数值', label)} type="number" min={field.min} max={max} step={field.step ?? 1} value={value ?? 0} onChange={e => { if (e.target.value !== '') change(e.target.value); }} /><span className="pt-unit">{field.unit}</span>
            </div> : field.type === 'color' ? <ColorInput label={label} value={String(value || '#aaaaaa')} onChange={change} />
                : field.type === 'select' ? <PatternSelect label={label} value={String(value ?? '')} disabled={disabled} onSelect={change} options={field.options?.map(([option, text]) => ({ value: String(option), label: text })) || []} />
                : field.type === 'image' ? <div className="pt-upload">
                    {state[`__${key}Img`]?.src && <img src={state[`__${key}Img`].src} alt={label} />}
                    <label className="pt-field-action"><Upload size={13} />{tUi(value ? '更换图片' : '上传图片')}<input id={`pt-${key}`} type="file" accept="image/*" aria-label={label} onChange={e => { const file = e.target.files?.[0]; if (file) onImage(field, file); e.target.value = ''; }} /></label>
                    {value && <button type="button" className="pt-icon" aria-label={tUi('移除{0}', label)} onClick={() => onImage(field, null)}><X size={14} /></button>}
                </div> : field.type === 'textarea' ? <textarea id={`pt-${key}`} className="pt-input" value={value ?? ''} rows={field.rows || 3} maxLength={2000} onChange={e => change(e.target.value)} />
                    : <input id={`pt-${key}`} className="pt-input" value={value ?? ''} maxLength={1000} placeholder={field.placeholder} onChange={e => change(e.target.value)} />}
        </div>;
    };
    return <fieldset className="pt-fields" disabled={disabled}>{generator.meta.id === 'contour' && state.__selected != null && <p className="pt-note" role="status">{tUi('正在编辑第 {0} 层', state.__selected)}</p>}{groups.map((group, index) => <details key={group.title} className="pt-group" open={state.__groups?.[group.title] ?? index < 3} onToggle={event => {
        const open = event.currentTarget.open;
        if (open !== (state.__groups?.[group.title] ?? index < 3)) onChange({ key: '__groups', type: 'text' }, { ...state.__groups, [group.title]: open });
    }}>
        <summary>{tUi(group.title)}</summary><div>{group.fields.map(fieldControl)}</div>
    </details>)}</fieldset>;
}
