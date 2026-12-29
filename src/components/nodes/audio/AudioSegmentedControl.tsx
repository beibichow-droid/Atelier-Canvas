import React from 'react';

export type AudioSegmentOption<T> = {
    value: T;
    label: string;
};

export function AudioSegmentedControl<T>({
    options,
    value,
    onChange,
    disabled = false,
    isDark,
}: {
    options: Array<AudioSegmentOption<T>>;
    value: T;
    onChange: (value: T) => void;
    disabled?: boolean;
    isDark: boolean;
}) {
    const index = options.findIndex((opt) => opt.value === value);
    const count = options.length;
    return (
        <div
            className={`relative grid rounded-lg p-0.5 ${
                isDark ? 'bg-white/10' : 'bg-zinc-200/80'
            } ${disabled ? 'pointer-events-none opacity-50' : ''}`}
            style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
        >
            {index >= 0 ? (
                <div
                    className={`pointer-events-none absolute top-0.5 bottom-0.5 rounded-md transition-all duration-200 ${
                        isDark ? 'bg-white/10' : 'bg-white'
                    }`}
                    style={{
                        left: `calc(${(index / count) * 100}% + 2px)`,
                        width: `calc(${100 / count}% - 4px)`,
                    }}
                />
            ) : null}
            {options.map((opt) => {
                const selected = opt.value === value;
                return (
                    <button
                        key={String(opt.label)}
                        type="button"
                        disabled={disabled}
                        onClick={(e) => {
                            e.stopPropagation();
                            onChange(opt.value);
                        }}
                        className={`relative z-10 whitespace-nowrap rounded-md px-2 py-1.5 text-center text-sm transition-colors duration-200 ${
                            selected
                                ? isDark ? 'text-white' : 'text-zinc-900'
                                : isDark ? 'text-white/50 hover:text-white' : 'text-zinc-500 hover:text-zinc-800'
                        }`}
                    >
                        {opt.label}
                    </button>
                );
            })}
        </div>
    );
}
