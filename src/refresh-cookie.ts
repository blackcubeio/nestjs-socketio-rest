import { REFRESH_COOKIE } from './socket-io-rest.interfaces';

/** The attributes of the refresh cookie — the same to set it and to clear it: httpOnly, `SameSite=None` and `Secure` (a
 * front served from another origin sends it in its XHR; `Secure` is accepted on localhost), on `/`. */
const COOKIE_ATTRIBUTES = 'Path=/; HttpOnly; Secure; SameSite=None';

/** The `Set-Cookie` of a refresh token, for the login of the application: expiring with the token. */
export function refreshCookie(refreshToken: string, expiresAt: Date): string {
    return `${REFRESH_COOKIE}=${refreshToken}; ${COOKIE_ATTRIBUTES}; Expires=${expiresAt.toUTCString()}`;
}

/** The `Set-Cookie` that clears the refresh cookie, with the attributes it was set with. */
export function clearedRefreshCookie(): string {
    return `${REFRESH_COOKIE}=; ${COOKIE_ATTRIBUTES}; Max-Age=0; Expires=${new Date(0).toUTCString()}`;
}

/** The refresh token of a `Cookie` header — the first `refreshToken` only —, `null` when absent or empty. */
export function refreshTokenOf(cookieHeader: string | undefined): string | null {
    let refreshToken: string | null = null;
    let isFound = false;

    for (const pair of (cookieHeader ?? '').split(';')) {
        const separator = pair.indexOf('=');

        if (isFound === false && separator > 0 && pair.slice(0, separator).trim() === REFRESH_COOKIE) {
            const value = pair.slice(separator + 1).trim();

            isFound = true;
            refreshToken = value === '' ? null : value;
        }
    }

    return refreshToken;
}
