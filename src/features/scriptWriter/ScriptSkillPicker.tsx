import { ChatAgentSkillPicker } from '../../components/panels/ChatAgentSkillPicker';
import { getScriptSkillOptions } from '../../config/scriptSkills';

export function ScriptSkillPicker({ value, onChange, placement = 'above', disabled = false, isDark = true }: {
    value?: string | null; onChange: (id: string | null) => void; placement?: 'above' | 'below'; disabled?: boolean; isDark?: boolean;
}) {
    const presets = getScriptSkillOptions().filter(item => item.source === 'agent')
        .map(item => ({ id: item.id, name: item.name, content: item.prompt, createdAt: 0 }));
    return <ChatAgentSkillPicker isDark={isDark} value={value?.startsWith('skill:') ? value.slice(6) : value}
        onChange={onChange} additionalSkills={presets} disabled={disabled} menuPlacement={placement === 'below' ? 'auto' : 'above'}
        menuAlign={placement === 'above' ? 'right' : 'left'} className="sw-skill-picker" />;
}
