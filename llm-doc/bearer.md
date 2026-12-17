# nestjs-socketio-rest — The bearer

Files: `src/socket-io-bearer.decorator.ts`, `src/socket-io-bearer-public.decorator.ts`, `src/socket-io-bearer.service.ts`,
`src/socket-io-bearer.guard.ts`, `src/socket-io-bearer.controller.ts`, `src/refresh-cookie.ts`,
`src/rest-socket.bridge.ts:200-285`.

## Contract

```typescript
export interface ISocketIOBearer<TUser = unknown> {
    verify(accessToken: string): TUser | null | Promise<TUser | null>;          // signature, expiry, account → identity, or null
    refresh(refreshToken: string): string | null | Promise<string | null>;     // refresh token → new access token, or null
}
```

`src/socket-io-rest.interfaces.ts:24-30`. On one provider of the application, marked `@SocketIOBearer()`
(`SetMetadata(SOCKET_IO_BEARER_KEY, true)`).

| Situation | Behaviour |
|---|---|
| one provider marked | bearer on; log `bearer on` (`src/socket-io-bearer.service.ts:46`) |
| none | every token refused; log `no bearer: every token refused` |
| two (distinct instances) | `Error('SocketIOBearerService: 2 providers marked @SocketIOBearer(), one expected')` at bootstrap (`:41-43`) |
| `verify` / `refresh` synchronous or returning a Promise | awaited (`:55`, `:70`) — measured with both (spec: `Tokens` async, `SyncTokens`) |
| `verify` / `refresh` throws or rejects | refusal (`:54-58`, `:69-73`) |
| empty token | never given to `verify` / `refresh` (`:53`, `:68`) |

## `SocketIOBearerGuard`

`src/socket-io-bearer.guard.ts:27-45`, `canActivate` async.

| Request | Result |
|---|---|
| route marked `@SocketIOBearerPublic()` on its method or its controller (`Reflector.getAllAndOverride`, `:28`) | passes, nothing checked, `request.user` not set |
| no `authorization`, not `Bearer `, token refused | `UnauthorizedException()` → `401 { message: 'Unauthorized', statusCode: 401 }` |
| `Bearer <token>` accepted by `verify` | `request.user = <identity>`, passes |

Works on HTTP and on a socket message (the request made of a message carries `authorization`; the guard context has
the handler and the controller, so `@SocketIOBearerPublic()` is read there too). As `APP_GUARD` it runs before the
guards of `@UseGuards`, which can read `request.user`.

Measured (spec, the guard as `APP_GUARD`): `POST /api/login` marked public on its method → `200` without a token;
`GET /api/health`, controller marked public → `200`, `user: null`, on HTTP and on the socket.

## `SocketIOBearerController`

`@SocketIOBearerPublic()`, `@Controller('auth')`, under the prefix of the application. Not `@SocketIOEnable()`: HTTP
only.

| Route | Answer (measured) |
|---|---|
| `POST /auth/refresh`, no `refreshToken` in `Cookie`, or the first one empty | `401 { message: 'no_refresh', error: 'Unauthorized', statusCode: 401 }` |
| `POST /auth/refresh`, `refresh()` resolves `null` | `401 { message: 'invalid_refresh', error: 'Unauthorized', statusCode: 401 }` |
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
| `await admit(socket)` in the gateway middleware | `src/rest-socket.bridge.ts:206-218` | `socket.handshake.auth.token` (string, else `''`); no bearer → error log, `false`; `verify` refuses → `false`; accepted → the socket keeps the token (`WeakMap`, `:147`) and `socket.data.user = <identity>`, `true` |
| each message | `:304`, `:321-324` | `authorization: Bearer <token of the socket>`, replacing one from `headersOf` |
| a message with `__bearerToken: <string, not empty>` | `:241`, `:266-272` | `verify` it — awaited — before serving; accepted → new token and `socket.data.user`, this message included; refused → warning `<channel> : __bearerToken refused on <id> — current token kept`, old token stays |
| no bearer | `:269` | `__bearerToken` ignored, still removed from the message |

Without `admit` the socket has no token: its messages carry only the `authorization` of `headersOf`, if any.

Measured (spec, 2026-12-17, asynchronous and synchronous bearers): handshake `secret` → `account-1`; `forged`, `''`, no
`auth` → refused; `headersOf` returning `Bearer forged` does not change the identity; `__bearerToken: 'fresh-secret'`
→ `account-2` on that message and the next; `__bearerToken: 'forged'` → `200`, still `account-1`.
