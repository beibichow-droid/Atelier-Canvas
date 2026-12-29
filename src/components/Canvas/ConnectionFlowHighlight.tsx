import { memo, useLayoutEffect, useRef } from 'react';
import { CONNECTION_FLOW_DEFAULTS, getConnectionFlowPeakColor, getConnectionFlowSweep, type ConnectionFlowSettings } from '../../utils/connectionFlowAppearance';
import { registerConnectionFlowMotion } from '../../utils/connectionFlowMotion';

interface Props {
    id: string;
    pathD: string;
    fromX: number;
    fromY: number;
    toX: number;
    toY: number;
    zoom: number;
    strokeWidth: number;
    isDark: boolean;
    settings?: Readonly<ConnectionFlowSettings>;
    priority?: number;
}

const gradientAnimations = new WeakMap<SVGLinearGradientElement, SVGAnimateElement[]>();

export function updateConnectionFlowGradient(gradient: SVGLinearGradientElement, fromX: number, fromY: number,
    toX: number, toY: number, zoom: number) {
    gradient.setAttribute('x1', String(fromX));
    gradient.setAttribute('y1', String(fromY));
    gradient.setAttribute('x2', String(toX));
    gradient.setAttribute('y2', String(toY));
    const sweep = getConnectionFlowSweep(Math.hypot(toX - fromX, toY - fromY), zoom, 1);
    let animations = gradientAnimations.get(gradient);
    if (!animations) {
        animations = Array.from(gradient.querySelectorAll('animate'));
        gradientAnimations.set(gradient, animations);
    }
    animations.forEach((animation, index) => {
        animation.setAttribute('values', sweep.offsets[index]);
    });
}

export const ConnectionFlowHighlight = memo(function ConnectionFlowHighlight({
    id, pathD, fromX, fromY, toX, toY, zoom, strokeWidth, isDark,
    settings = CONNECTION_FLOW_DEFAULTS, priority = 0,
}: Props) {
    const group = useRef<SVGGElement>(null);
    const gradientId = `connection-flow-${id.replace(/[^A-Za-z0-9_-]/g, '_')}`;
    const sweep = getConnectionFlowSweep(Math.hypot(toX - fromX, toY - fromY), zoom, settings.speed);
    const colors = [settings.startColor, settings.startColor,
        getConnectionFlowPeakColor(settings.endColor, isDark), settings.endColor, settings.endColor];
    const opacity = [0, 0.65, 1, 0.9, 0];
    useLayoutEffect(() => registerConnectionFlowMotion(group.current!, priority), [priority, settings, sweep.duration]);
    return <g ref={group} data-connection-flow="true" pointerEvents="none">
        <defs>
            <linearGradient id={gradientId} data-connection-flow-gradient="true" gradientUnits="userSpaceOnUse"
                x1={fromX} y1={fromY} x2={toX} y2={toY}>
                {colors.map((color, index) => <stop key={index} stopColor={color} stopOpacity={opacity[index]}>
                    <animate attributeName="offset" values={sweep.offsets[index]} dur={sweep.duration}
                        begin="indefinite" repeatCount="indefinite" />
                </stop>)}
            </linearGradient>
        </defs>
        <path className="edge-flow-glow" d={pathD} stroke={`url(#${gradientId})`} fill="none"
            strokeWidth={Math.min(7, Math.max(5, strokeWidth + 3))} opacity={isDark ? 0.38 : 0.16}
            vectorEffect="non-scaling-stroke" strokeLinecap="round" />
        <path className="edge-flow" d={pathD} stroke={`url(#${gradientId})`} fill="none"
            strokeWidth={Math.min(3, Math.max(1.75, strokeWidth))} vectorEffect="non-scaling-stroke" strokeLinecap="round" />
    </g>;
});
