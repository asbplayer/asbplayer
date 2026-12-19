export const extensionAuthFlowQueryParam = 'auth_flow';
export const extensionAuthFlowValue = 'extension';

export function authPageUrl(appUrl: string, { extensionLogin = false } = {}): string {
    const trimmed = appUrl.trim();
    if (!trimmed) {
        throw new Error('App URL is not configured');
    }
    const baseUrl = trimmed.endsWith('/') ? trimmed : `${trimmed}/`;
    const url = new URL('auth', baseUrl);
    if (extensionLogin) {
        url.searchParams.set(extensionAuthFlowQueryParam, extensionAuthFlowValue);
    }
    return url.toString();
}
