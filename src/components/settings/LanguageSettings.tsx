import { useState } from 'react';
import { Check } from 'lucide-react';
import { setUiLanguage, tUi, UI_LANGUAGES, useUiLanguage, type UiLanguage } from '../../i18n/uiLanguage';
import { SettingsPreferenceRow } from './SettingsPreferenceRow';
import './languageSettings.css';

export function LanguageSettings() {
    const language = useUiLanguage();
    const [error, setError] = useState(false);
    const choose = async (next: UiLanguage) => {
        setError(false);
        try { await setUiLanguage(next); }
        catch { setError(true); }
    };
    return (
        <SettingsPreferenceRow
            title={tUi('界面语言')}
            description={tUi('应用于全局设置、画布节点、言绘和工具界面。切换后立即生效，并自动保存。')}
        >
            <div className="settings-language-options" role="radiogroup" aria-label={tUi('界面语言')}>
                {UI_LANGUAGES.map(item => (
                    <label
                        key={item.id}
                        className={`settings-language-option${language === item.id ? ' is-selected' : ''}`}
                        lang={item.id}
                    >
                        <input
                            className="settings-language-radio"
                            type="radio"
                            name="app-ui-language"
                            value={item.id}
                            checked={language === item.id}
                            onChange={() => void choose(item.id)}
                        />
                        <span>{item.name}</span>
                        {language === item.id && <Check size={17} aria-hidden="true" />}
                    </label>
                ))}
            </div>
            <p className="settings-pref-desc settings-language-note">{tUi('提示词、节点正文、自定义名称和生成内容保持原样。')}</p>
            {error && <p role="alert" className="settings-pref-desc">{tUi('语言包加载失败，请重试。')}</p>}
        </SettingsPreferenceRow>
    );
}
