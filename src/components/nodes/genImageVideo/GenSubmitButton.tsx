import { memo } from 'react';
import { ArrowUp, Loader2 } from 'lucide-react';
import { flushGenNodePromptEditor } from '../../../utils/genNodePromptContentEditable';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


type Props = {
    nodeId: string;
    isDark: boolean;
    isGeneratingUi: boolean;
    directorActive: boolean;
    directorConnecting: boolean;
    onGenerate: () => void;
};

/** 提交控件只消费状态与命令，不负责模型参数或导演会话生命周期。 */
export const GenSubmitButton = memo(function GenSubmitButton({ nodeId, isDark, isGeneratingUi, directorActive, directorConnecting, onGenerate }: Props) {
    useUiLanguage();
    return (
        <span className="qiaodoumayi-gen-submit-wrap inline-flex items-center shrink-0 ml-0.5">
            <button
                type="button"
                aria-label={
                    directorActive
                        ? directorConnecting
                            ? tUi("正在连接导演会话")
                            : tUi("发送导演指令")
                        : isGeneratingUi
                          ? tUi("生成中")
                          : tUi("生成")
                }
                aria-busy={isGeneratingUi && !directorActive}
                disabled={isGeneratingUi && !directorActive}
                className={`qiaodoumayi-gen-submit p-1.5 rounded-md border shrink-0 ${
                    isGeneratingUi && !directorActive ? '' : 'active:scale-95'
                } ${
                    isDark
                        ? 'bg-transparent hover:bg-white/5 text-white border-white/30'
                        : 'bg-transparent hover:bg-black/5 text-gray-900 border-gray-300'
                }`}
                onMouseDown={(e) => {
                    e.stopPropagation();
                    if (isGeneratingUi && !directorActive) return;
                    flushGenNodePromptEditor(nodeId);
                }}
                onClick={(e) => {
                    e.stopPropagation();
                    if (isGeneratingUi && !directorActive) return;
                    onGenerate();
                }}
                title={
                    directorActive
                        ? directorConnecting
                            ? tUi("正在连接导演会话")
                            : tUi("发送当前提示词作为导演指令")
                        : isGeneratingUi
                          ? tUi("生成中")
                          : tUi("生成")
                }
            >
                {isGeneratingUi && !directorActive ? (
                    <Loader2 size={16} className="animate-spin" aria-hidden />
                ) : directorConnecting ? (
                    <Loader2 size={16} className="animate-spin" aria-hidden />
                ) : (
                    <ArrowUp size={16} strokeWidth={2.5} aria-hidden />
                )}
            </button>
        </span>
    );
});
