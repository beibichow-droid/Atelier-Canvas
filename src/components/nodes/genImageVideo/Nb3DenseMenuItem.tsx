import React, { useState } from 'react';
import { ChevronDown, ChevronRight, Loader2, Mountain } from 'lucide-react';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';
import {
    NB3_DENSE_TASKS,
    NB3_DENSE_TASK_LABELS,
    type Nb3DenseTask,
} from '../../../utils/nanoBanana3ToolsFal';

type Nb3DenseMenuItemProps = {
    processing?: boolean;
    menuItemClass: (active?: boolean) => string;
    onRun: (task: Nb3DenseTask) => void;
};

/** 工具栏「深度/法线图」（Nano Banana 3 dense-perception）：展开后选任务 */
export function Nb3DenseMenuItem({ processing = false, menuItemClass, onRun }: Nb3DenseMenuItemProps) {
    useUiLanguage();
    const [expanded, setExpanded] = useState(false);
    return (
        <>
            <button
                type="button"
                disabled={processing}
                className={`${menuItemClass(expanded)} disabled:opacity-60`}
                onClick={(e) => {
                    e.stopPropagation();
                    if (processing) return;
                    setExpanded((v) => !v);
                }}
            >
                {processing ? (
                    <Loader2 size={14} className="shrink-0 animate-spin" />
                ) : (
                    <Mountain size={14} className="shrink-0" />
                )}
                <span className="flex-1">{processing ? tUi('深度/法线图生成中…') : tUi('深度/法线图')}</span>
                {expanded ? <ChevronDown size={12} className="shrink-0 opacity-60" /> : <ChevronRight size={12} className="shrink-0 opacity-60" />}
            </button>
            {expanded && !processing
                ? NB3_DENSE_TASKS.map((task) => (
                      <button
                          key={task}
                          type="button"
                          className={`${menuItemClass(false)} pl-8`}
                          onClick={(e) => {
                              e.stopPropagation();
                              setExpanded(false);
                              onRun(task);
                          }}
                      >
                          <span className="flex-1">{tUi(NB3_DENSE_TASK_LABELS[task])}</span>
                      </button>
                  ))
                : null}
        </>
    );
}
