import React from 'react';

interface SettingsToggleProps {
    checked: boolean;
    onChange: (next: boolean) => void;
    disabled?: boolean;
    label?: string;
}

export const SettingsToggle: React.FC<SettingsToggleProps> = ({
    checked,
    onChange,
    disabled = false,
    label,
}) => {
    return (
        <button
            type="button"
            role="switch"
            aria-checked={checked}
            aria-label={label}
            disabled={disabled}
            onClick={() => onChange(!checked)}
            className={`settings-toggle${checked ? ' is-on' : ''}${disabled ? ' is-disabled' : ''}`}
        >
            <span className="settings-toggle-thumb" />
        </button>
    );
};
