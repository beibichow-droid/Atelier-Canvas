import React, { memo } from 'react';

interface CircularProgressProps {
    progress: number; // 0-100
    size?: number;
    strokeWidth?: number;
    isDark?: boolean;
    showPercentage?: boolean;
    className?: string;
}

/**
 * 环形进度条组件
 * 用于替代简单的spinner，提供更直观的进度可视化
 */
const CircularProgressComponent: React.FC<CircularProgressProps> = ({
    progress,
    size = 48,
    strokeWidth = 4,
    isDark = true,
    showPercentage = true,
    className = ''
}) => {
    const radius = (size - strokeWidth) / 2;
    const circumference = radius * 2 * Math.PI;
    const offset = circumference - (progress / 100) * circumference;
    
    // 进度颜色渐变
    const getProgressColor = () => {
        if (progress < 30) return isDark ? '#3b82f6' : '#0ea5e9'; // 蓝色
        if (progress < 70) return isDark ? '#8b5cf6' : '#6366f1'; // 紫色
        return isDark ? '#22c55e' : '#10b981'; // 绿色
    };
    
    const progressColor = getProgressColor();
    const trackColor = isDark ? '#27272a' : '#e4e4e7';
    
    return (
        <div className={`relative inline-flex items-center justify-center ${className}`}>
            <svg
                width={size}
                height={size}
                className="transform -rotate-90"
            >
                {/* 背景轨道 */}
                <circle
                    cx={size / 2}
                    cy={size / 2}
                    r={radius}
                    fill="none"
                    stroke={trackColor}
                    strokeWidth={strokeWidth}
                />
                
                {/* 进度环 - 带动画 */}
                <circle
                    cx={size / 2}
                    cy={size / 2}
                    r={radius}
                    fill="none"
                    stroke={progressColor}
                    strokeWidth={strokeWidth}
                    strokeLinecap="round"
                    strokeDasharray={circumference}
                    strokeDashoffset={offset}
                    className="circular-progress-ring transition-all duration-300 ease-out"
                    style={{
                        filter: `drop-shadow(0 0 4px ${progressColor}40)`
                    }}
                />
                
                {/* 进度为0时显示旋转动画 */}
                {progress === 0 && (
                    <circle
                        cx={size / 2}
                        cy={size / 2}
                        r={radius}
                        fill="none"
                        stroke={progressColor}
                        strokeWidth={strokeWidth}
                        strokeLinecap="round"
                        strokeDasharray={`${circumference * 0.25} ${circumference * 0.75}`}
                        className="animate-spin origin-center"
                        style={{
                            transformOrigin: 'center',
                            animation: 'spin 1.5s linear infinite'
                        }}
                    />
                )}
            </svg>
            
            {/* 中心百分比文字 */}
            {showPercentage && (
                <div 
                    className="absolute inset-0 flex items-center justify-center"
                    style={{ fontSize: size * 0.22 }}
                >
                    <span className={`font-semibold ${isDark ? 'text-zinc-200' : 'text-zinc-700'}`}>
                        {Math.round(progress)}%
                    </span>
                </div>
            )}
        </div>
    );
};

export const CircularProgress = memo(CircularProgressComponent);

export default CircularProgress;
