import React from 'react';

interface SettingsPreferenceRowProps {
    title: string;
    description?: React.ReactNode;
    action?: React.ReactNode;
    children?: React.ReactNode;
}

export const SettingsPreferenceRow: React.FC<SettingsPreferenceRowProps> = ({
    title,
    description,
    action,
    children,
}) => {
    return (
        <section className="settings-pref-block">
            <div className="settings-pref-row">
                <div className="settings-pref-copy">
                    <h4 className="settings-pref-title">{title}</h4>
                    {description ? <div className="settings-pref-desc">{description}</div> : null}
                </div>
                {action ? <div className="settings-pref-action">{action}</div> : null}
            </div>
            {children}
        </section>
    );
};
