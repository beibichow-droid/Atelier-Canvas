/**
 * 镜头工坊相机 / 配色 / 风格面板的示意画面：都是 DirectorScene 那间小摄影棚和像素小机器人，
 * 相机按机身、镜头、焦距、光圈叠加成像效果，配色给布景上色，风格换整套布景。
 * 只是示意，不参与生成；生成用的是 config/directorToolbox.ts 里的提示词。
 */
import React, { useId } from 'react';
import { DirectorScene, Grain, Vignette, frame, paletteSceneVars, type SceneVars } from './DirectorScene';

const cls = (wide?: boolean, extra?: string) => ['director-scene-art', wide ? 'is-wide' : '', extra || ''].filter(Boolean).join(' ');

// ── 相机 ──

export interface CameraPick { cameraId?: string | null; lensId?: string | null; focalLengthId?: string | null; apertureId?: string | null }
const CAMERA_GRADE: Record<string, string> = {
    warm_35mm_film: 'sepia(.22) saturate(1.12) contrast(1.04)',
    vhs_tape: 'saturate(1.35) contrast(.88) brightness(1.04)',
    documentary_16mm_film: 'saturate(.72) sepia(.12) contrast(1.06)',
    bw_documentary: 'grayscale(1) contrast(1.18)',
    y2k_compact: 'brightness(1.1) saturate(1.22) contrast(1.12)',
};
const LENS_GRADE: Record<string, string> = {
    warm_vintage_lens: 'sepia(.32) contrast(.9) brightness(1.03)',
    soft_mist_lens: 'contrast(.88) brightness(1.04)',
};
/** 焦距越长，取景越紧：机器人在画面里越大，背景越少。 */
const FOCAL_SCALE: Record<string, number> = { focal_24mm: .8, focal_35mm: 1, focal_85mm: 1.45, focal_135mm: 1.95 };

export function CameraSceneArt({ config, wide }: { config: CameraPick; wide?: boolean }) {
    const uid = useId().replace(/:/g, '');
    const { cameraId, lensId, focalLengthId, apertureId } = config;
    const scale = (FOCAL_SCALE[focalLengthId || ''] ?? 1) * (lensId === 'fisheye_lens' ? .82 : 1);
    const filter = [CAMERA_GRADE[cameraId || ''], LENS_GRADE[lensId || '']].filter(Boolean).join(' ');
    return <DirectorScene
        className={cls(wide, 'director-camera-art')}
        data-aperture={apertureId || undefined}
        frameStyle={{ transform: `translate(70px, 74px) scale(${scale}) translate(-70px, -74px)` }}
        style={filter ? { filter } : undefined}
        over={grain => <>
            <defs>
                <pattern id={`${uid}-scan`} width="4" height="2" patternUnits="userSpaceOnUse"><rect width="4" height="1" fill="#000" opacity=".22" /></pattern>
                <radialGradient id={`${uid}-flash`} cx="50%" cy="60%" r="55%"><stop offset="0" stopColor="#fff" stopOpacity=".55" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></radialGradient>
                <radialGradient id={`${uid}-mist`} cx="50%" cy="40%" r="70%"><stop offset="0" stopColor="#fff" stopOpacity=".42" /><stop offset="1" stopColor="#fff" stopOpacity=".08" /></radialGradient>
                <linearGradient id={`${uid}-leak`} x1="0" y1="0" x2="1" y2=".4"><stop offset="0" stopColor="#ff5a1f" stopOpacity=".75" /><stop offset=".35" stopColor="#ffb347" stopOpacity=".35" /><stop offset=".7" stopColor="#ffb347" stopOpacity="0" /></linearGradient>
            </defs>
            {cameraId === 'warm_35mm_film' && <Grain url={grain} opacity={.22} />}
            {cameraId === 'documentary_16mm_film' && <><Grain url={grain} opacity={.36} /><Vignette opacity={.45} /></>}
            {cameraId === 'bw_documentary' && <Grain url={grain} opacity={.2} />}
            {cameraId === 'vhs_tape' && <>
                <rect className="dmm-vhs-scan" y="-2" width="140" height="116" fill={`url(#${uid}-scan)`} />
                <text className="dmm-osd" x="8" y="14">PLAY ▶</text>
                <text className="dmm-osd" x="132" y="104" textAnchor="end">SP 0:00:12</text>
            </>}
            {cameraId === 'y2k_compact' && <>
                <rect className="dmm-y2k-flash" width="140" height="112" fill={`url(#${uid}-flash)`} />
                <text className="dmm-osd is-date" x="132" y="104" textAnchor="end">'03 07 18</text>
            </>}
            {lensId === 'cinema_screen_lens' && <>
                <path className="dmm-flare" d="M0 62H140" />
                <rect width="140" height="14" fill="#000" /><rect y="98" width="140" height="14" fill="#000" />
            </>}
            {lensId === 'soft_mist_lens' && <rect width="140" height="112" fill={`url(#${uid}-mist)`} />}
            {lensId === 'light_leak_lens' && <rect className="dmm-leak" width="140" height="112" fill={`url(#${uid}-leak)`} />}
            {lensId === 'fisheye_lens' && <ellipse className="dmm-fisheye" cx="70" cy="56" rx="78" ry="66" />}
        </>}
    />;
}

// ── 配色 ──

export function PaletteSceneArt({ colors, wide }: { colors: string[]; wide?: boolean }) {
    return <DirectorScene className={cls(wide)} vars={paletteSceneVars(colors)} />;
}

// ── 风格 ──

interface StyleScene {
    vars: SceneVars;
    transform?: string;
    filter?: string;
    clouds?: boolean;
    tufts?: boolean;
    back?: React.ReactNode;
    over?: (grain: string, uid: string) => React.ReactNode;
}

const archPath = (x: number, y: number, w: number, h: number) => `M${x} ${y + h}V${y + w * .6}Q${x} ${y} ${x + w / 2} ${y - w * .2}Q${x + w} ${y} ${x + w} ${y + w * .6}V${y + h}Z`;

const STYLE_SCENES: Record<string, StyleScene> = {
    wes_anderson: {
        vars: { wallTop: '#F3C6CF', wallBottom: '#EDB4C0', floor: '#F2D48A', horizon: '#D9B25E', cloud: '#FFF6E6', light: '#FFF3F0', shadow: 'rgba(120, 60, 70, .2)' },
        clouds: false, tufts: false,
        back: <g shapeRendering="crispEdges">
            <rect x="54" y="26" width="32" height="46" fill="#9FCFC9" /><rect x="57" y="29" width="26" height="43" fill="#C9E6E1" />
            <rect x="16" y="28" width="22" height="22" fill="#9FCFC9" /><rect x="19" y="31" width="16" height="16" fill="#FFF6E6" />
            <rect x="102" y="28" width="22" height="22" fill="#9FCFC9" /><rect x="105" y="31" width="16" height="16" fill="#FFF6E6" />
            <rect x="0" y="66" width="140" height="6" fill="#E89AAA" />
        </g>,
    },
    '3d_animation': {
        vars: { wallTop: '#B9E0FF', wallBottom: '#E6F3FF', floor: '#9FD47A', horizon: '#86C065', tuft: '#5FAE4A', tuftDark: '#3F8C35', bot: '#EF8A5C' },
        filter: 'saturate(1.12)',
        over: (_, uid) => <>
            <defs><radialGradient id={`${uid}-key`} cx="22%" cy="12%" r="80%"><stop offset="0" stopColor="#fff" stopOpacity=".5" /><stop offset=".6" stopColor="#fff" stopOpacity="0" /></radialGradient></defs>
            <rect width="140" height="112" fill={`url(#${uid}-key)`} /><Vignette opacity={.18} />
        </>,
    },
    dark_action_anime: {
        vars: { wallTop: '#9FD2F2', wallBottom: '#E1F0F4', floor: '#B9D98C', horizon: '#9CC272', tuft: '#79B257', tuftDark: '#5A9447', bot: '#E9875F' },
        over: grain => <><rect width="140" height="112" fill="#FFF0CF" opacity=".14" /><Grain url={grain} opacity={.1} /></>,
    },
    hong_kong_night: {
        vars: { wallTop: '#0F1F1B', wallBottom: '#1C3A30', floor: '#2A2A1C', horizon: '#5A5A2A', tuft: '#334A2B', tuftDark: '#1F2F1C', light: '#E8D27A', bot: '#E0A040', shadow: 'rgba(0, 0, 0, .4)' },
        clouds: false,
        back: <g className="dmm-style-neon" fill="none" strokeWidth="1.6">
            <rect x="14" y="12" width="14" height="40" stroke="#2FE3A0" /><path d="M17 20h8M17 28h8M17 36h8M17 44h8" stroke="#2FE3A0" />
            <rect x="96" y="18" width="30" height="12" stroke="#FF5A7A" /><path d="M100 24h22" stroke="#FF5A7A" />
            <circle cx="62" cy="34" r="4" fill="#FFD27A" stroke="none" opacity=".8" /><circle cx="84" cy="40" r="3" fill="#FFD27A" stroke="none" opacity=".6" />
        </g>,
        over: grain => <>
            <path className="dmm-style-streak" d="M0 40h60M30 52h90M10 88h70" stroke="#FFD27A" strokeWidth="2" opacity=".18" />
            <Grain url={grain} opacity={.38} /><Vignette opacity={.5} />
        </>,
    },
    gothic_horror: {
        vars: { wallTop: '#151B2C', wallBottom: '#262B41', floor: '#221E28', horizon: '#3B3346', tuft: '#3A2A35', tuftDark: '#561A24', light: '#9FB0D0', bot: '#B8343C', shadow: 'rgba(0, 0, 0, .5)' },
        clouds: false,
        back: <g>
            <path d={archPath(52, 20, 36, 52)} fill="#3F4C6E" /><path d={archPath(57, 26, 26, 46)} fill="#5D1C28" />
            <path d={archPath(14, 24, 20, 34)} fill="#3F4C6E" /><path d={archPath(106, 24, 20, 34)} fill="#3F4C6E" />
        </g>,
        over: () => <><rect className="dmm-style-flash" width="140" height="112" fill="#D8E0FF" opacity="0" /><Vignette opacity={.75} /></>,
    },
    shaw_brothers_wuxia: {
        vars: { wallTop: '#D8402F', wallBottom: '#F0C048', floor: '#8D2A1C', horizon: '#5B1A14', tuft: '#2F6B3A', tuftDark: '#1F4A2A', cloud: '#FFF2C8', light: '#FFE7A0' },
        filter: 'saturate(1.25) contrast(1.08)',
        back: <g>
            <path d="M-10 72L18 40L36 58L58 30L82 62L104 44L150 72Z" fill="#3B7A5A" />
            <path d="M-10 72L30 54L52 66L90 50L120 64L150 58V72Z" fill="#2A5A44" />
        </g>,
        over: grain => <><Grain url={grain} opacity={.28} /><Vignette opacity={.3} /></>,
    },
    zombie_train: {
        vars: { wallTop: '#98A198', wallBottom: '#7D8880', floor: '#4B524C', horizon: '#3A413C', light: '#D8E0D8', bot: '#C9714F', shadow: 'rgba(0, 0, 0, .3)' },
        clouds: false, tufts: false,
        transform: `rotate(-2 70 72) ${frame(1.32, 70, 72)}`,
        back: <g shapeRendering="crispEdges">
            {[8, 44, 80, 116].map(x => <g key={x}><rect x={x} y="20" width="26" height="22" fill="#2C3430" /><rect x={x + 2} y="22" width="22" height="18" fill="#5E6E66" /></g>)}
            <rect x="30" y="0" width="2" height="72" fill="#C0C6C0" /><rect x="108" y="0" width="2" height="72" fill="#C0C6C0" />
            <rect x="-10" y="10" width="160" height="2" fill="#C0C6C0" />
        </g>,
        over: grain => <><rect width="16" height="112" fill="#000" opacity=".85" /><rect x="124" width="16" height="112" fill="#000" opacity=".85" /><Grain url={grain} opacity={.26} /></>,
    },
    hyper_frenzy: {
        vars: { wallTop: '#24124A', wallBottom: '#5B2A8A', floor: '#1C2A6A', horizon: '#FF4FD8', tuft: '#3A4FD0', tuftDark: '#24308A', cloud: '#FFB3F0', light: '#7AF0FF', bot: '#FF8A5C', shadow: 'rgba(0, 0, 0, .35)' },
        filter: 'saturate(1.2)',
        back: <path className="dmm-style-neon" d="M10 30H50M90 22H130M20 48H40M100 50H128" stroke="#4FF2FF" strokeWidth="2" opacity=".85" />,
        over: (_, uid) => <>
            <defs><radialGradient id={`${uid}-halo`} cx="50%" cy="62%" r="60%"><stop offset="0" stopColor="#FF4FD8" stopOpacity=".38" /><stop offset="1" stopColor="#FF4FD8" stopOpacity="0" /></radialGradient></defs>
            <rect className="dmm-style-halo" width="140" height="112" fill={`url(#${uid}-halo)`} />
        </>,
    },
    taiwan_idol_drama: {
        vars: { wallTop: '#F6E2B4', wallBottom: '#EFCF92', floor: '#C9B07A', horizon: '#B39760', tuft: '#8EA05A', tuftDark: '#6F8546', cloud: '#FFF8E6', bot: '#E07B55' },
        filter: 'contrast(.9) brightness(1.04)',
        over: grain => <>
            <rect width="140" height="112" fill="#FFCC66" opacity=".12" /><Grain url={grain} opacity={.12} />
            <circle className="dmm-rec" cx="11" cy="11" r="2.4" fill="#E5484D" /><text className="dmm-osd" x="16" y="13.5">REC</text>
            <text className="dmm-osd" x="132" y="104" textAnchor="end">2003.07.18</text>
        </>,
    },
    liminal_space: {
        vars: { wallTop: '#D9D3A6', wallBottom: '#C8C08D', floor: '#B7AD7C', horizon: '#A59C6B', light: '#F6F4DC', bot: '#C98A60', shadow: 'rgba(60, 55, 30, .2)' },
        clouds: false, tufts: false,
        transform: frame(.72, 70, 74),
        filter: 'contrast(.94) saturate(.82)',
        back: <g shapeRendering="crispEdges">
            <g className="dmm-style-lights">{[-40, 0, 40, 80, 120, 160].map(x => <rect key={x} x={x} y="4" width="22" height="4" fill="#FBFBE8" />)}</g>
            <rect x="104" y="44" width="14" height="28" fill="#6E6A4A" />
        </g>,
        over: grain => <Grain url={grain} opacity={.32} />,
    },
};

/** 风格示意里机器人在跑的几种（标签里有跟拍）。 */
const STYLE_RUN = new Set(['zombie_train', 'hyper_frenzy']);

export function StyleSceneArt({ id, wide }: { id: string; wide?: boolean }) {
    const uid = useId().replace(/:/g, '');
    const scene = STYLE_SCENES[id];
    if (!scene) return <DirectorScene className={cls(wide)} />;
    return <DirectorScene className={cls(wide)} data-style={id} data-run={STYLE_RUN.has(id) || undefined} vars={scene.vars} transform={scene.transform} clouds={scene.clouds} tufts={scene.tufts}
        style={scene.filter ? { filter: scene.filter } : undefined} back={scene.back} over={grain => scene.over?.(grain, uid)} />;
}
