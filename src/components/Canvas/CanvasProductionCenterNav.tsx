import React from 'react';
import { ChevronLeft } from 'lucide-react';
import {
    openProductionCenter,
    useProductionCenterState,
} from '../../stores/productionCenterStore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export function CanvasProductionCenterNav() {
    useUiLanguage();
    const center = useProductionCenterState();
    const nestedTitle = center.tab === 'permissions' ? '安全设置' : '';
    return (
        <>
            {nestedTitle ? (
                <div className="production-center-subnav">
                    <button type="button" onClick={() => openProductionCenter('current')}>
                        <ChevronLeft size={13} />{tUi(" 返回开始")}</button>
                    <span>{tUi(nestedTitle)}</span>
                </div>
            ) : null}
        </>
    );
}
