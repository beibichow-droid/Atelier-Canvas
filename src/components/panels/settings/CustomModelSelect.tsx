import { useId } from 'react';
import { NodeParamDropdown, type NodeParamDropdownProps } from '../../UI/NodeParamDropdown';

export type CustomModelSelectState = Pick<NodeParamDropdownProps, 'isDark' | 'activeDropdown' | 'setActiveDropdown'>;
type Props = CustomModelSelectState & Pick<NodeParamDropdownProps, 'value' | 'options' | 'onSelect' | 'disabled'> & {
    label: string;
};

/** 自定义模型设置复用画布参数列表，包括弹窗内定位和关闭交互。 */
export function CustomModelSelect({ label, ...props }: Props) {
    const scopeId = useId();
    return <NodeParamDropdown {...props} scopeId={scopeId} dropdownType="custom-model"
        ariaLabel={label}
        menuPlacement="auto" maxMenuHeight={360} menuClassName="settings-model-select-menu"
        className="settings-model-select [&_.node-dropdown-button]:rounded-lg [&_.node-dropdown-button]:px-3 [&_.node-dropdown-button]:py-2 [&_.node-dropdown-button]:text-sm" />;
}
