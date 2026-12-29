import { aliyunVideoPollUrl } from '../utils/aliyunVideoOfficial';
import { fetchWithTauriProxy } from '../utils/tauriProxy';

/** 查询不存在的任务验证鉴权，不提交图片/视频或文本生成。 */
export async function testAliyunConnection(baseUrl: string, apiKey: string): Promise<{ success: boolean; message: string }> {
    try {
        const response = await fetchWithTauriProxy(aliyunVideoPollUrl(baseUrl, '00000000-0000-4000-8000-000000000000'), {
            method: 'GET', headers: { Authorization: `Bearer ${apiKey}` },
        });
        const data = await response.json().catch(() => null);
        if (response.ok && !data?.code && data?.output?.task_status === 'UNKNOWN') {
            return { success: true, message: '百炼鉴权与任务查询正常；未创建生成任务，模型权限和余额仍需实际生成验证。' };
        }
        const errorMessage = typeof data?.error === 'string' ? data.error : data?.error?.message;
        const detail = [data?.code, data?.message ?? errorMessage].filter(value => typeof value === 'string').join('：');
        const hint = data?.code === 'Endpoint.AccessDenied'
            ? '该 Key 无权访问此业务空间域名，请核对 Key 对应的 API Host、业务空间和地域。'
            : response.status === 401
              ? '请核对 API Key 及所属地域。'
              : !detail
                ? response.status >= 500 ? '代理或上游服务错误，请稍后重试。' : '返回内容不是有效的百炼任务查询响应，请检查 BASE URL。'
                : '';
        return { success: false, message: `HTTP ${response.status}：${detail}${detail && hint ? '\n' : ''}${hint}`.split(apiKey).join('[已隐藏 Key]') };
    } catch (error) {
        const message = error instanceof Error ? error.message : '网络请求失败';
        return { success: false, message: `百炼连接失败：${message}`.split(apiKey).join('[已隐藏 Key]') };
    }
}
