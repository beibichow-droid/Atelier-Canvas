/**
 * 日志管理工具
 * 根据环境自动控制日志输出
 */

// 判断是否为生产环境
const isProduction = import.meta.env.PROD;
const isDevelopment = import.meta.env.DEV;

// 日志级别
export enum LogLevel {
    DEBUG = 0,
    INFO = 1,
    WARN = 2,
    ERROR = 3,
    NONE = 4
}

// 当前日志级别（只显示警告和错误，避免性能问题）
const currentLogLevel = LogLevel.WARN;

/**
 * 日志工具类
 */
class Logger {
    private prefix: string;

    constructor(prefix: string = '') {
        this.prefix = prefix;
    }

    /**
     * 调试日志（仅开发环境）
     */
    debug(...args: any[]) {
        if (currentLogLevel <= LogLevel.DEBUG) {
            console.log(this.prefix, ...args);
        }
    }

    /**
     * 信息日志
     */
    info(...args: any[]) {
        if (currentLogLevel <= LogLevel.INFO) {
            console.info(this.prefix, ...args);
        }
    }

    /**
     * 警告日志
     */
    warn(...args: any[]) {
        if (currentLogLevel <= LogLevel.WARN) {
            console.warn(this.prefix, ...args);
        }
    }

    /**
     * 错误日志（始终显示）
     */
    error(...args: any[]) {
        if (currentLogLevel <= LogLevel.ERROR) {
            console.error(this.prefix, ...args);
        }
    }

    /**
     * 创建子日志器
     */
    child(subPrefix: string): Logger {
        return new Logger(`${this.prefix}[${subPrefix}]`);
    }
}

/**
 * 创建日志器
 */
export function createLogger(prefix: string): Logger {
    return new Logger(`[${prefix}]`);
}

/**
 * 默认日志器
 */
export const logger = new Logger('[App]');

/**
 * 性能监控
 */
export class PerformanceMonitor {
    private marks: Map<string, number> = new Map();

    /**
     * 开始计时
     */
    start(label: string) {
        if (isDevelopment) {
            this.marks.set(label, performance.now());
        }
    }

    /**
     * 结束计时并输出
     */
    end(label: string) {
        if (isDevelopment) {
            const startTime = this.marks.get(label);
            if (startTime) {
                const duration = performance.now() - startTime;
                console.log(`[Performance] ${label}: ${duration.toFixed(2)}ms`);
                this.marks.delete(label);
            }
        }
    }
}

export const perfMonitor = new PerformanceMonitor();
