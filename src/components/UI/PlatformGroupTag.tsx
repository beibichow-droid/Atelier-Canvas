import React from 'react';
import {
  formatPlatformGroupDisplayLabel,
  getPlatformGroupTagColors,
} from '../../utils/platformGroupTokens';

type PlatformGroupTagProps = {
  label: string;
  shortLabel?: string;
  group: string;
  className?: string;
};

/** 与设置面板「常用标签」一致的实心色块样式；分组名首字母大写 */
export const PlatformGroupTag: React.FC<PlatformGroupTagProps> = ({
  label,
  shortLabel,
  group,
  className = '',
}) => {
  const colors = getPlatformGroupTagColors(group);
  const full = formatPlatformGroupDisplayLabel(label);
  const abbreviated = shortLabel !== undefined && shortLabel !== label;
  return (
    <span
      title={abbreviated ? full : undefined}
      className={`sketch-platform-group-tag inline-flex items-center justify-center max-w-full px-2 py-0.5 rounded-full text-[9px] leading-none truncate ${className}`}
      style={{
        backgroundColor: colors.color,
        color: colors.textColor,
      }}
    >
      {abbreviated ? (
        <>
          <span aria-hidden="true">{formatPlatformGroupDisplayLabel(shortLabel)}</span>
          <span className="sr-only">{full}</span>
        </>
      ) : full}
    </span>
  );
};
