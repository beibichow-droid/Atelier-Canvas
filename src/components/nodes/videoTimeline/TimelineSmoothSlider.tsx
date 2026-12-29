import { clamp } from './timelineMath';

interface TimelineSmoothSliderProps {
    min: number;
    max: number;
    step: number;
    value: number;
    ariaLabel: string;
    className?: string;
    onChange: (value: number) => void;
}

export function TimelineSmoothSlider({
    min,
    max,
    step,
    value,
    ariaLabel,
    className,
    onChange,
}: TimelineSmoothSliderProps) {
    return (
        <input
            type="range"
            min={0}
            max={1000}
            step={1}
            value={1000 * Math.log(value / min) / Math.log(max / min)}
            aria-label={ariaLabel}
            aria-valuetext={`${value.toFixed(1)} px/s`}
            className={className}
            onPointerDown={(event) => event.stopPropagation()}
            onChange={(event) => {
                const next = min * Math.pow(max / min, Number(event.target.value) / 1000);
                onChange(clamp(Math.round(next / step) * step, min, max));
            }}
            onKeyDown={(event) => {
                event.stopPropagation();
            }}
        />
    );
}
