import { useId, useRef } from 'react';
import characters from './botCharacters.json';
import { useStudioContentTheme } from './studioContentTheme';

// DS Bot artwork, Apache-2.0. Attribution: public/third-party/ds-bot/NOTICE.txt.
export type BotAvatarLook = { shape: string; color: string; image?: string };
type Character = { body: string; shade: string; light: string; paints?: (string | number)[][]; eyes: number[][] };
export const BOT_SHAPES = Object.keys(characters);
export const BOT_COLORS = ['#000000', '#A27952', '#FF3E51', '#FF781C', '#FFAF38', '#00C972', '#1CC3B0', '#2A92FE', '#A97EFE', '#FF5EB1', '#959595', 'aurora'];
const labels = ['鲸鱼', '星星', '月牙', '幽灵', '圆方', '小牛', '花朵', '水滴', '花生', '飞碟', '兔子', '小猫', '信标', '十字', '磁铁', '橡果', '积木', '软方块', '圆环', '宝石'];
export const DEFAULT_BOT_LOOK: BotAvatarLook = { shape: 'cushion', color: '#FF3E51' };
export function randomBotLook(): BotAvatarLook {
    return { shape: BOT_SHAPES[1 + Math.floor(Math.random() * (BOT_SHAPES.length - 1))], color: BOT_COLORS[2 + Math.floor(Math.random() * 8)] };
}
export function validBotLook(value?: Partial<BotAvatarLook>): BotAvatarLook {
    return { shape: BOT_SHAPES.includes(value?.shape || '') ? value!.shape! : DEFAULT_BOT_LOOK.shape,
        color: value?.color === 'aurora' || /^#[0-9a-f]{6}$/i.test(value?.color || '') ? value!.color! : DEFAULT_BOT_LOOK.color,
        image: /^data:image\/(png|jpeg|webp);base64,/.test(value?.image || '') ? value!.image : undefined };
}
export function BotAvatar({ look, active = false, size = 36, chief = false }: { look?: BotAvatarLook; active?: boolean; size?: number; chief?: boolean }) {
    const id = useId().replace(/:/g, ''), { isDark } = useStudioContentTheme();
    const value = validBotLook(look), shape = (characters as Record<string, Character>)[value.shape];
    const color = value.color === '#000000' && isDark ? '#f1f2f4' : value.color;
    return <span className={`studio-bot-avatar${active ? ' is-working' : ''}`} style={{ width: size, height: size }} aria-hidden="true">
        {value.image ? <img src={value.image} alt="" /> : <svg viewBox="0 0 100 100" className="studio-bot-shape">
            <defs><linearGradient id={`${id}-gradient`} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#A4FFB0" /><stop offset=".42" stopColor="#00F0E4" /><stop offset="1" stopColor="#2E9EF7" /></linearGradient>
                <mask id={`${id}-eyes`}><rect width="100" height="100" fill="white" />{shape.eyes.map(([x, y, w, h, tilt], index) => <g key={index} transform={`translate(${x} ${y}) rotate(${tilt})`}><rect className="studio-bot-eye" x={-w / 2} y={-h / 2} width={w} height={h} rx={w / 2} fill="black" /></g>)}</mask></defs>
            <g mask={`url(#${id}-eyes)`}><path d={shape.body} fill={color === 'aurora' ? `url(#${id}-gradient)` : color} />{shape.paints?.map(([d, fill, opacity], index) => <path key={index} d={String(d)} fill={String(fill)} opacity={Number(opacity)} />)}<path d={shape.shade} fill="#000" opacity=".14" /><path d={shape.light} fill="#fff" opacity=".16" /></g>
        </svg>}{chief && <span className="studio-bot-chief-star">★</span>}{active && <i className="studio-bot-avatar-live" />}
    </span>;
}

async function avatarFromFile(file: File): Promise<string> {
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type) || file.size > 8 * 1024 * 1024) throw new Error('请选择 8 MB 以内的 PNG、JPG、WebP 或 GIF 图片');
    const image = await createImageBitmap(file);
    try {
        const canvas = document.createElement('canvas'); canvas.width = canvas.height = 192;
        const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('无法读取头像');
        const edge = Math.min(image.width, image.height);
        ctx.drawImage(image, (image.width - edge) / 2, (image.height - edge) / 2, edge, edge, 0, 0, 192, 192);
        return canvas.toDataURL('image/png');
    } finally { image.close(); }
}
export function BotAvatarPicker({ value, onChange, onError }: { value: BotAvatarLook; onChange: (value: BotAvatarLook) => void; onError: (error: unknown) => void }) {
    const upload = useRef<HTMLInputElement>(null);
    return <div className="studio-bot-look-picker">
        <div className="studio-bot-shapes" role="group" aria-label="角色形象">{BOT_SHAPES.map((shape, index) => <button type="button" key={shape} aria-label={labels[index] || shape} aria-pressed={!value.image && value.shape === shape} onClick={() => onChange({ ...value, shape, image: undefined })}><BotAvatar look={{ shape, color: value.color }} size={39} /></button>)}</div>
        <div className="studio-bot-colors" role="group" aria-label="角色颜色">{BOT_COLORS.map(color => <button type="button" key={color} aria-label={`颜色 ${color}`} aria-pressed={value.color === color} style={{ background: color === 'aurora' ? 'linear-gradient(135deg,#A4FFB0,#00F0E4,#2E9EF7)' : color }} onClick={() => onChange({ ...value, color, image: undefined })} />)}</div>
        <div className="studio-bot-look-actions"><button type="button" onClick={() => onChange(randomBotLook())}>随机</button><button type="button" onClick={() => upload.current?.click()}>{value.image ? '更换照片' : '上传照片'}</button>{value.image && <button type="button" onClick={() => onChange({ ...value, image: undefined })}>移除照片</button>}</div>
        <input ref={upload} type="file" hidden accept="image/png,image/jpeg,image/webp,image/gif" onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void avatarFromFile(file).then(image => onChange({ ...value, image })).catch(onError); }} />
    </div>;
}
