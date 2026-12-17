# @blackcube/nestjs-socketio-rest — LLM index

**Role:** the REST routes of a NestJS application marked `@SocketIOEnable()` served on Socket.IO by the same controller
methods, through Nest (guards, pipes, interceptors, resolved from the module of the controller), the answer in the ack
as an HTTP response; and the access token of the application (a provider marked `@SocketIOBearer()`: `verify`,
`refresh`, synchronous or not) checked the same way on REST and on the socket, with the refresh and logout routes and
the refresh cookie.

## Package card

| | |
|---|---|
| Package | `@blackcube/nestjs-socketio-rest` |
| Entry | the package root only; ES module and CommonJS; 14 runtime exports (`src/index.ts:1-9`) |
| Module | `SocketIORestModule.forRoot(options)` — global (`src/socket-io-rest.module.ts:17`) |
| Bridge | `RestSocketBridge`: `admit(socket): Promise<boolean>`, `serve(socket)`, `channels` |
| Decorators | `SocketIOEnable()` (`SOCKET_IO_ENABLE_KEY`), `SocketIOBearer()` (`SOCKET_IO_BEARER_KEY`), `SocketIOBearerPublic()` (`SOCKET_IO_BEARER_PUBLIC_KEY`) |
| Bearer | `SocketIOBearerGuard`, `SocketIOBearerController` (`POST /auth/refresh`, `POST /auth/logout`), `refreshCookie(refreshToken, expiresAt: Date)` |
| Constants | `SOCKET_BEARER_FIELD = '__bearerToken'`, `REFRESH_COOKIE = 'refreshToken'`, `SOCKET_IO_REST_OPTIONS` |
| Types | `ISocketIOBearer<TUser>`, `ISocketIORestOptions`, `ISocketIORestResponse<T>` |
| Not exported | `SocketIOBearerService` (injectable: the module exports it), the cookie readers |
| Requires | peers `@nestjs/common` ^12.1.3, `@nestjs/core` ^12.1.3, `socket.io` ^4.8.4 (`package.json:44-48`); the gateway needs `@nestjs/websockets`, `@nestjs/platform-socket.io` |
| Rust counterpart | `axum-socketio-rest` (crates.io): same protocol, same answers |
| Client | `@blackcube/aurelia-api` (`AuthCodec`, `AuthReconnectCodec`) |
| License | BSD-3-Clause |

## Rules

- The routes are read at `onApplicationBootstrap` (`src/rest-socket.bridge.ts:170-198`); a route marked later is not served. Two routes on one channel: the application does not start (`:192-194`).
- Verbs carried: GET, POST, PUT, PATCH, DELETE (`:17-23`); `@All`, `@Head`… are not served.
- The channel is `<verb>:<path>` without the prefix (`:364`); the `path` of the request carries `options.prefix` (`:328`). `prefix` must equal the prefix REST serves under, or guards and `@Req().path` read another path.
- Guards: global (`ApplicationConfig`, `APP_GUARD` included), then controller, then method (`:400-406`). A guard class of `@UseGuards` is taken from the module of the controller; absent there, the application does not start (`:410-428`). `false` → 403 `Forbidden resource` (`:288-294`).
- Pipes and interceptors — global, `@UsePipes` / `@UseInterceptors` of the controller and of the method, parameter pipes, as classes or instances — are resolved from the module of the controller (`contextCreatorOf`, `:386-396`), as on REST.
- Exception filters do not run on the socket (`{ guards: false, interceptors: true, filters: false }`, `:358`): a failure is `options.errorOf` or the default (`:254`, `:91-111`); 5xx are logged with their stack (`:256-258`).
- Path parameter: string or number → `String(value)`, anything else → `''` (`:313`). The rest is the query for GET, the body otherwise (DELETE included) (`:333-334`).
- `headersOf` names are lowercased (`:317-319`); the token of the socket replaces an `authorization` given there (`:321-324`).
- `__bearerToken` is always taken out of the message (`:308`); when valid it is adopted BEFORE the message is served — awaited (`:241`, `:266-272`); refused, the current token stays.
- `verify` and `refresh` may be synchronous or return a Promise: the package awaits them (`src/socket-io-bearer.service.ts:55`, `:70`). A throw or a rejection is a refusal. The empty token is never given to `verify` (`:53`, `src/rest-socket.bridge.ts:276`).
- `admit` returns a Promise: the gateway middleware calls `next` in its `then`.
- Two providers marked `@SocketIOBearer()` → the application does not start (`src/socket-io-bearer.service.ts:41-43`). None → every token refused; `admit` logs an error and resolves `false` (`src/rest-socket.bridge.ts:211-212`).
- `SocketIOBearerGuard` lets a route marked `@SocketIOBearerPublic()` — its method or its controller (`Reflector.getAllAndOverride`) — through unchecked, `request.user` left unset (`src/socket-io-bearer.guard.ts:28-30`). `SocketIOBearerController` carries it (`src/socket-io-bearer.controller.ts:15`).
- The refresh reads the FIRST `refreshToken` of the `Cookie` header; empty → `no_refresh` (`src/refresh-cookie.ts:18-33`).
- `SocketIOBearerController` is not marked `@SocketIOEnable()`: refresh and logout are HTTP only.

## Parts

| File | Content | Read when |
|---|---|---|
| `routes.md` | Discovery, channels, the request made of a message, argument decorators, guards, pipes, interceptors, answers and failures. | before marking a route |
| `bearer.md` | `ISocketIOBearer`, the guard and public routes, refresh and logout (status and bodies), the cookie, `admit`, the token of a socket, the adoption. | before wiring the authentication |
| `protocol.md` | Handshake, channel, message, ack, HTTP routes, the `@blackcube/aurelia-api` side. | before writing a client |
| `integration.md` | Installation, module, gateway, what the application provides, build, tests. | before plugging the package in |
| `extension.md` | Options, overridable points, what does not extend. | before extending |
