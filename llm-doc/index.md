# @blackcube/nestjs-socketio-rest — LLM index

**Role:** the REST routes of a NestJS application marked `@SocketIOEnable()` served on Socket.IO by the same controller
methods, through Nest (guards, global pipes, global interceptors), the answer in the ack as an HTTP response; and the
access token of the application (a provider marked `@SocketIOBearer()`: `verify`, `refresh`) checked the same way on
REST and on the socket, with the refresh and logout routes and the refresh cookie.

## Package card

| | |
|---|---|
| Package | `@blackcube/nestjs-socketio-rest` |
| Entry | the package root only; ES module and CommonJS; 12 runtime exports (`src/index.ts:1-8`) |
| Module | `SocketIORestModule.forRoot(options)` — global (`src/socket-io-rest.module.ts:17`) |
| Bridge | `RestSocketBridge`: `admit(socket)`, `serve(socket)`, `channels` |
| Decorators | `SocketIOEnable()` (`SOCKET_IO_ENABLE_KEY`), `SocketIOBearer()` (`SOCKET_IO_BEARER_KEY`) |
| Bearer | `SocketIOBearerGuard`, `SocketIOBearerController` (`POST /auth/refresh`, `POST /auth/logout`), `refreshCookie(refreshToken, expiresAt: Date)` |
| Constants | `SOCKET_BEARER_FIELD = '__bearerToken'`, `REFRESH_COOKIE = 'refreshToken'`, `SOCKET_IO_REST_OPTIONS` |
| Types | `ISocketIOBearer<TUser>`, `ISocketIORestOptions`, `ISocketIORestResponse<T>` |
| Not exported | `SocketIOBearerService` (injectable: the module exports it), the cookie readers |
| Requires | peers `@nestjs/common` ^12.1.3, `@nestjs/core` ^12.1.3, `socket.io` ^4.8.4 (`package.json:44-48`); the gateway needs `@nestjs/websockets`, `@nestjs/platform-socket.io` |
| Rust counterpart | `axum-socketio-rest` (crates.io): same protocol, same answers |
| Client | `@blackcube/aurelia-api` (`AuthCodec`, `AuthReconnectCodec`) |
| License | BSD-3-Clause |

## Rules

- The routes are read at `onApplicationBootstrap` (`src/rest-socket.bridge.ts:169-197`); a route marked later is not served. Two routes on one channel: the application does not start (`:191-193`).
- Verbs carried: GET, POST, PUT, PATCH, DELETE (`:17-23`); `@All`, `@Head`… are not served.
- The channel is `<verb>:<path>` without the prefix (`:363`); the `path` of the request carries `options.prefix` (`:327`). `prefix` must equal the prefix REST serves under, or guards and `@Req().path` read another path.
- Guards: global (`ApplicationConfig`, `APP_GUARD` included), then controller, then method (`:383-389`). A guard class of `@UseGuards` is taken from the module of the controller; absent there, the application does not start (`:393-411`). `false` → 403 `Forbidden resource` (`:288-292`).
- Exception filters do not run on the socket (`{ guards: false, interceptors: true, filters: false }`, `:357`): a failure is `options.errorOf` or the default (`:253`, `:91-111`); 5xx are logged with their stack (`:255-257`).
- A parameter pipe given as a CLASS (`@Param('n', ParseIntPipe)`) does not run on the socket, without a word; given as an INSTANCE (`new ParseIntPipe()`) it runs (measured 2026-12-17). `@UsePipes` / `@UseInterceptors` on a controller are not carried; global ones are.
- Path parameter: string or number → `String(value)`, anything else → `''` (`:312`). The rest is the query for GET/DELETE, the body otherwise (`:332-333`).
- `headersOf` names are lowercased (`:316-318`); the token of the socket replaces an `authorization` given there (`:320-323`).
- `__bearerToken` is always taken out of the message (`:307`); when valid it is adopted BEFORE the message is served (`:240`, `:265-271`); refused, the current token stays.
- `verify` and `refresh` are called synchronously, never awaited (`src/socket-io-bearer.service.ts:54`, `:69`): an async `verify` returns a Promise, which is not `null` — every token would pass. A throw is a refusal. The empty token is never given to `verify` (`:52`, `src/rest-socket.bridge.ts:275`).
- Two providers marked `@SocketIOBearer()` → the application does not start (`src/socket-io-bearer.service.ts:40-42`). None → every token refused; `admit` logs an error and returns `false` (`src/rest-socket.bridge.ts:210-211`).
- `SocketIOBearerGuard` lets `SocketIOBearerController` through by class identity (`src/socket-io-bearer.guard.ts:25`): a subclass of the controller is guarded.
- The refresh reads the FIRST `refreshToken` of the `Cookie` header; empty → `no_refresh` (`src/refresh-cookie.ts:18-33`).
- `SocketIOBearerController` is not marked `@SocketIOEnable()`: refresh and logout are HTTP only.

## Parts

| File | Content | Read when |
|---|---|---|
| `routes.md` | Discovery, channels, the request made of a message, argument decorators, guards, pipes, interceptors, answers and failures. | before marking a route |
| `bearer.md` | `ISocketIOBearer`, the guard, refresh and logout (status and bodies), the cookie, `admit`, the token of a socket, the adoption. | before wiring the authentication |
| `protocol.md` | Handshake, channel, message, ack, HTTP routes, the `@blackcube/aurelia-api` side. | before writing a client |
| `integration.md` | Installation, module, gateway, what the application provides, build, tests. | before plugging the package in |
| `extension.md` | Options, overridable points, what does not extend. | before extending |
