import React, { memo, useCallback, useSyncExternalStore } from 'react';
import { Check, Loader2, X } from 'lucide-react';
import type { ApiTestProgressSource } from '../../../hooks/apiTestProgress';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


type Props = {
    modelId: string;
    status: 'idle' | 'success' | 'error' | undefined;
    progress: ApiTestProgressSource;
    isDark: boolean;
    validationOnly?: boolean;
    onTest: (modelId: string) => Promise<void>;
};

/** 只订阅当前模型的测试进度和提示，避免提示更新唤醒设置宿主和画布。 */
export const ApiConnectionTestControl = memo(function ApiConnectionTestControl({ modelId, status, progress, isDark, onTest, validationOnly }: Props) {
    useUiLanguage();
    const getTesting = useCallback(() => progress.getSnapshot().apiTesting === modelId, [progress, modelId]);
    const getHint = useCallback(() => progress.getSnapshot().apiTestHints[modelId], [progress, modelId]);
    const isTesting = useSyncExternalStore(progress.subscribe, getTesting, getTesting);
    const hint = useSyncExternalStore(progress.subscribe, getHint, getHint);
    const divider = isDark ? 'sketch-divider-dark' : 'sketch-divider';
    const testBtnDark = isDark ? ' sketch-test-btn-dark' : '';
    return <>
        <div className={`settings-model-test mt-3 pt-2 ${divider} flex justify-end`}>
            <button
                onClick={() => onTest(modelId)}
                disabled={isTesting}
                className={`sketch-test-btn${testBtnDark}${
                    status === 'success'
                        ? ' sketch-test-btn-success'
                        : status === 'error'
                            ? ' sketch-test-btn-error'
                            : ''
                }`}
            >
                {isTesting ? (
                    <>
                        <Loader2 size={10} className="animate-spin" /> {tUi("测试中...")}
                    </>
                ) : status === 'success' ? (
                    <>
                        <Check size={10} /> {validationOnly ? tUi("配置有效") : tUi("连接成功")}
                    </>
                ) : status === 'error' ? (
                    <>
                        <X size={10} /> {validationOnly ? tUi("配置有误") : tUi("连接失败")}
                    </>
                ) : (
                    validationOnly ? tUi("校验配置") : tUi("测试连接")
                )}
            </button>
        </div>
        {hint && (
            <div
                className={`settings-model-test-hint mt-1 text-[10px] text-right whitespace-pre-wrap ${
                    status === 'success'
                        ? 'text-green-500'
                        : status === 'error'
                            ? 'text-red-500'
                            : isDark
                                ? 'text-zinc-500'
                                : 'text-zinc-400'
                }`}
            >
                {hint}
            </div>
        )}
    </>;
});
