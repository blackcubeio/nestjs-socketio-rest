# nestjs-socketio-rest — The bearer

Files: `src/socket-io-bearer.decorator.ts`, `src/socket-io-bearer.service.ts`, `src/socket-io-bearer.guard.ts`,
`src/socket-io-bearer.controller.ts`, `src/refresh-cookie.ts`, `src/rest-socket.bridge.ts:199-283`.

## Contract

```typescript
export interface ISocketIOBearer<TUser = unknown> {
    verify(accessToken: string): TUser | null;      // signature, expiry → identity, or null
    refresh(refreshToken: string): string | null;   // refresh token → new access token, or null
}
```

`src/socket-io-rest.interfaces.ts:24-29`. On one provider of the application, marked `@SocketIOBearer()`
(`SetMetadata(SOCKET_IO_BEARER_KEY, true)`).

| Situation | Behaviour |
|---|---|
| one provider marked | bearer on; log `bearer on` (`src/socket-io-bearer.service.ts:45`) |
| none | every token refused; log `no bearer: every token refused` |
| two (distinct instances) | `Error('SocketIOBearerService: 2 providers marked @SocketIOBearer(), one expected')` at bootstrap (`:40-42`) |
| `verify` / `refresh` throws | refusal (`:53-57`, `:68-72`) |
| `verify` / `refresh` returns a Promise | not awaited (`:54`, `:69`): a Promise is not `null` — write them synchronous |
| empty token | never given to `verify` / `refresh` (`:52`, `:67`) |

## `SocketIOBearerGuard`

`src/socket-io-bearer.guard.ts:24-41`.

| Request | Result |
|---|---|
| handler of `SocketIOBearerController` (class identity) | passes, nothing checked |
| no `authorization`, not `Bearer `, token refused | `UnauthorizedException()` → `401 { message: 'Unauthorized', statusCode: 401 }` |
| `Bearer <token>` accepted by `verify` | `request.user = <identity>`, passes |

Works on HTTP and on a socket message (the request made of a message carries `authorization`). As `APP_GUARD` it runs
before the guards of `@UseGuards`, which can read `request.user` — and it guards every route but
`SocketIOBearerController`, the login of the application included: with a login, place it per controller
(`@UseGuards(SocketIOBearerGuard)`).

## `SocketIOBearerController`

`@Controller('auth')`, under the prefix of the application. Not `@SocketIOEnable()`: HTTP only.

| Route | Answer (measured) |
|---|---|
| `POST /auth/refresh`, no `refreshToken` in `Cookie`, or the first one empty | `401 { message: 'no_refresh', error: 'Unauthorized', statusCode: 401 }` |
| `POST /auth/refresh`, `refresh()` returns `null` | `401 { message: 'invalid_refresh', error: 'Unauthorized', statusCode: 401 }` |
| `POST /auth/refresh`, accepted | `200 { token }` |
| `POST /auth/logout` | `200 { ok: true }`, `Set-Cookie` starting with `refreshToken=;`, carrying `Max-Age=0`, `HttpOnly`, `Secure`, `SameSite=None`, `Path=/` (`clearedRefreshCookie`, `src/refresh-cookie.ts:13-15`: `Expires=` the epoch) |

The `Cookie` header is parsed by the package (`src/refresh-cookie.ts:18-33`): no `cookie-parser`; the first
`refreshToken` only.

## Cookie

`refreshCookie(refreshToken, expiresAt: Date)` (`src/refresh-cookie.ts:8-10`):
`refreshToken=<token>; Path=/; HttpOnly; Secure; SameSite=None; Expires=<expiresAt.toUTCString()>` — measured for
`new Date(1_800_000_000_000)`: `Expires=Fri, 15 Jan 2027 08:00:00 GMT`. The application sets it at its login
(`response.setHeader('Set-Cookie', …)`). Attributes are fixed (`:5`).

## The socket

| Step | Code | Behaviour |
|---|---|---|
| `admit(socket)` in the gateway middleware | `src/rest-socket.bridge.ts:205-217` | `socket.handshake.auth.token` (string, else `''`); no bearer → error log, `false`; `verify` refuses → `false`; accepted → the socket keeps the token (`WeakMap`, `:146`) and `socket.data.user = <identity>`, `true` |
| each message | `:303`, `:320-323` | `authorization: Bearer <token of the socket>`, replacing one from `headersOf` |
| a message with `__bearerToken: <string, not empty>` | `:265-271` | `verify` it before serving; accepted → new token and `socket.data.user`, this message included; refused → warning `<channel> : __bearerToken refused on <id> — current token kept`, old token stays |
| no bearer | `:268` | `__bearerToken` ignored, still removed from the message |

Without `admit` the socket has no token: its messages carry only the `authorization` of `headersOf`, if any.

Measured (spec, 2026-12-17): handshake `secret` → `account-1`; `forged`, `''`, no `auth` → refused; `headersOf`
returning `Bearer forged` does not change the identity; `__bearerToken: 'fresh-secret'` → `account-2` on that message
and the next; `__bearerToken: 'forged'` → `200`, still `account-1`.
