import { memo, useEffect, useRef } from 'react';

export const VOICE_BAR_COUNT = 20;

export const VOICE_ENVELOPE = Array.from({ length: VOICE_BAR_COUNT }, (_, i) => {
    const t = (i / (VOICE_BAR_COUNT - 1)) * Math.PI;
    const s = Math.sin(t);
    return 0.1 + 0.9 * s * s;
});

export const VoiceWaveform = memo(function VoiceWaveform({
    analyserNode,
    className,
}: {
    analyserNode: AnalyserNode | null;
    className?: string;
}) {
    const barsRef = useRef<Array<HTMLDivElement | null>>([]);
    const rafRef = useRef(0);
    const analyserRef = useRef(analyserNode);
    analyserRef.current = analyserNode;
    const bufRef = useRef<Uint8Array<ArrayBuffer> | null>(null);

    useEffect(() => {
        if (analyserNode) {
            analyserNode.minDecibels = -90;
            analyserNode.maxDecibels = -10;
            analyserNode.smoothingTimeConstant = 0.6;
            bufRef.current = new Uint8Array(new ArrayBuffer(analyserNode.frequencyBinCount));
        } else {
            bufRef.current = null;
        }
    }, [analyserNode]);

    useEffect(() => {
        const loop = () => {
            const analyser = analyserRef.current;
            const buf = bufRef.current;
            const active = !!(analyser && buf);
            if (active) analyser!.getByteFrequencyData(buf!);

            for (let i = 0; i < VOICE_BAR_COUNT; i += 1) {
                const bar = barsRef.current[i];
                if (!bar) continue;
                let level: number;
                if (active) {
                    const third = Math.ceil(buf!.length / 3);
                    const from = Math.floor((i / VOICE_BAR_COUNT) * third);
                    const to = Math.floor(((i + 1) / VOICE_BAR_COUNT) * third);
                    let sum = 0;
                    for (let j = from; j < to; j += 1) sum += buf![j];
                    level = Math.pow(sum / Math.max(1, to - from) / 255, 0.3);
                } else {
                    level = Math.sin(Date.now() / 150 + i * 0.8) * 0.5 + 0.5;
                }
                bar.style.height = `${2 + VOICE_ENVELOPE[i] * level * 20}px`;
            }
            rafRef.current = requestAnimationFrame(loop);
        };
        rafRef.current = requestAnimationFrame(loop);
        return () => cancelAnimationFrame(rafRef.current);
    }, []);

    return (
        <div className={`voice-waveform ${className ?? ''}`} aria-hidden>
            {Array.from({ length: VOICE_BAR_COUNT }).map((_, i) => (
                <div
                    key={i}
                    ref={(el) => {
                        barsRef.current[i] = el;
                    }}
                    className="voice-waveform__bar"
                />
            ))}
        </div>
    );
});
