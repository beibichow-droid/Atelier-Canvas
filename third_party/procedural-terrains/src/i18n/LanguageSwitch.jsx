import { useLanguage } from './LanguageContext.jsx';
import { translateText, SUPPORTED_LANGUAGES } from './language.js';
import './language.css';

export default function LanguageSwitch({ className = 'language-switch' }) {
  const { language, setLanguage } = useLanguage();
  const label = translateText('Interface language');
  return (
    <select className={className} value={language} onChange={event => setLanguage(event.target.value)} aria-label={label} title={label}>
      {SUPPORTED_LANGUAGES.map(locale => <option key={locale} value={locale} lang={locale}>{({ zh: '中文', en: 'English', fr: 'Français' })[locale]}</option>)}
    </select>
  );
}
