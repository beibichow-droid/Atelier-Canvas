import { setProjectPrivacy, useProjectPrivacy } from '../../utils/projectPrivacy';
import { SettingsPreferenceRow } from './SettingsPreferenceRow';
import { SettingsToggle } from './SettingsToggle';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export function PrivacySettings() {
    useUiLanguage();
    const enabled = useProjectPrivacy();
    return (
        <SettingsPreferenceRow
            title={tUi("隐私模式")}
            description={tUi("截图或分享屏幕时，隐藏项目名称和封面。")}
            action={<SettingsToggle label={tUi("隐私模式")} checked={enabled} onChange={setProjectPrivacy} />}
        >
            <ul className="settings-privacy-notes">
                <li>{tUi("首页和项目库不显示封面。")}</li>
                <li>{tUi("侧栏、画布标题和项目菜单不显示名称。")}</li>
                <li>{tUi("画布里的内容仍然可见，项目数据不变。开启后立即生效。")}</li>
            </ul>
        </SettingsPreferenceRow>
    );
}
