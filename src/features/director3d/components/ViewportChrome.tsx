import React, { memo, useEffect, useRef } from 'react';
import * as THREE from 'three';
import { Maximize2, RotateCcw } from 'lucide-react';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


export type ViewAxis = 'x' | 'y' | 'z' | 'perspective';

interface AxisGizmoProps {
    onAlign: (axis: ViewAxis) => void;
    onReset: () => void;
    onFrameAll: () => void;
    activeAxis?: ViewAxis | null;
    /** 给了就每帧按这个相机的朝向转动 X/Y/Z，拖动视角时实时跟随 */
    getCamera?: () => THREE.Camera | null;
}

const axisButton = (active: boolean) =>
    `absolute grid place-items-center rounded-full text-[9px] font-semibold leading-none shadow-[0_1px_3px_rgba(0,0,0,0.45)] transition-[box-shadow] ${
        active ? 'ring-1 ring-white/70' : 'hover:ring-1 hover:ring-white/35'
    }`;

const SIZE = 64;
const CENTER = SIZE / 2;
const RADIUS = 22;
const AXES = [
    { axis: 'x' as const, label: 'X', title: '侧面（X）', dir: new THREE.Vector3(1, 0, 0), dot: 'bg-red-400', line: '#f87171' },
    { axis: 'y' as const, label: 'Y', title: '俯视（Y）', dir: new THREE.Vector3(0, 1, 0), dot: 'bg-emerald-400', line: '#34d399' },
    { axis: 'z' as const, label: 'Z', title: '正面（Z）', dir: new THREE.Vector3(0, 0, 1), dot: 'bg-blue-400', line: '#60a5fa' },
];
/** 没有相机时的静态摆位（与旧版一致：X 右、Y 上、Z 下） */
const STATIC_END: Record<'x' | 'y' | 'z', [number, number, number]> = { x: [RADIUS, 0, 0], y: [0, -RADIUS, 0], z: [0, RADIUS, 0] };

export const AxisGizmo = memo<AxisGizmoProps>(({ onAlign, onReset, onFrameAll, activeAxis, getCamera }) => {
    useUiLanguage();
    const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
    const lineRefs = useRef<Array<SVGLineElement | null>>([]);
    const getCameraRef = useRef(getCamera);
    getCameraRef.current = getCamera;
    useEffect(() => {
        let raf = 0;
        const inverse = new THREE.Quaternion();
        const v = new THREE.Vector3();
        let lastKey = '';
        const place = (ends: Array<[number, number, number]>) => {
            ends.forEach(([x, y, depth], i) => {
                const button = buttonRefs.current[i];
                const line = lineRefs.current[i];
                if (button) {
                    button.style.left = `${CENTER + x - 8}px`;
                    button.style.top = `${CENTER + y - 8}px`;
                    // 朝向屏幕外的轴压在上面；朝里的轴变淡，读起来更像 3D。
                    button.style.zIndex = String(depth > 0 ? 3 : 1);
                    button.style.opacity = depth < -0.35 ? '0.55' : '1';
                }
                if (line) { line.setAttribute('x2', String(CENTER + x)); line.setAttribute('y2', String(CENTER + y)); line.style.opacity = depth < -0.35 ? '0.35' : '0.75'; }
            });
        };
        const tick = () => {
            const camera = getCameraRef.current?.();
            if (camera) {
                inverse.copy(camera.quaternion).invert();
                const ends = AXES.map(({ dir }) => {
                    v.copy(dir).applyQuaternion(inverse);
                    return [v.x * RADIUS, -v.y * RADIUS, v.z] as [number, number, number];
                });
                const key = ends.map(e => e.map(n => n.toFixed(2)).join(',')).join('|');
                if (key !== lastKey) { lastKey = key; place(ends); }
            } else if (lastKey !== 'static') {
                lastKey = 'static';
                place(AXES.map(({ axis }) => STATIC_END[axis]));
            }
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, []);
    return (
        <div data-director-axis className="pointer-events-auto absolute right-4 top-4 z-20 flex flex-col items-center gap-1.5">
            <div className="relative" style={{ width: SIZE, height: SIZE }}>
                <svg className="pointer-events-none absolute inset-0" width={SIZE} height={SIZE} aria-hidden>
                    {AXES.map(({ axis, line }, i) => (
                        <line key={axis} ref={el => { lineRefs.current[i] = el; }} x1={CENTER} y1={CENTER} x2={CENTER} y2={CENTER} stroke={line} strokeWidth={1.5} strokeLinecap="round" />
                    ))}
                </svg>
                {AXES.map(({ axis, label, title, dot }, i) => (
                    <button key={axis} ref={el => { buttonRefs.current[i] = el; }} type="button" title={tUi(title)} onClick={() => onAlign(axis)}
                        className={`${axisButton(activeAxis === axis)} h-4 w-4 ${dot} text-black`} style={{ left: CENTER - 8, top: CENTER - 8 }}>
                        {label}
                    </button>
                ))}
                <button
                    type="button"
                    title={tUi("透视")}
                    onClick={() => onAlign('perspective')}
                    className={`${axisButton(activeAxis === 'perspective')} left-1/2 top-1/2 z-[2] h-3 w-3 -translate-x-1/2 -translate-y-1/2 bg-zinc-200`}
                />
            </div>
            <div className="flex gap-1">
                <button onClick={onReset} className="flex h-5 items-center gap-1 rounded bg-[#242424]/95 px-2 text-[9px] text-zinc-500 hover:text-zinc-100" title={tUi("重置视角")}>
                    <RotateCcw size={9} />{tUi("重置")}</button>
                <button onClick={onFrameAll} className="flex h-5 items-center gap-1 rounded bg-[#242424]/95 px-2 text-[9px] text-zinc-500 hover:text-zinc-100" title={tUi("框住全部 (Home)")}>
                    <Maximize2 size={9} />{tUi("全场")}</button>
            </div>
        </div>
    );
});

AxisGizmo.displayName = 'AxisGizmo';
