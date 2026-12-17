# nestjs-socketio-rest — Extension

## Extension points

| Where | Member | Use |
|---|---|---|
| options | `headersOf(socket)` | headers for every request made of a message (a tenant, a locale); `authorization` is overridden by the token of the socket |
| | `errorOf(error, channel)` | the answer of every failure, in place of the default — the place of an exception filter on the socket |
| | `include` | which modules are read |
| decorators | `SOCKET_IO_ENABLE_KEY`, `SOCKET_IO_BEARER_KEY`, `SOCKET_IO_BEARER_PUBLIC_KEY` | read by `Reflector`: an application decorator can compose them (`applyDecorators(SocketIOEnable(), SocketIOBearerPublic(), …)`) |
| guards | any `CanActivate` after `SocketIOBearerGuard` | reads `request.user`, the identity `verify` returned; runs on HTTP and on the socket alike |
| pipes, interceptors | `@UsePipes`, `@UseInterceptors`, parameter pipes, classes or instances | resolved from the module of the controller, as on REST |
| the bearer | the provider `ISocketIOBearer` | any token scheme: JWT, opaque tokens, a database lookup — synchronous or returning a Promise |
| public routes | `@SocketIOBearerPublic()` | on a method or a controller |
| cookie | `refreshCookie()` | the login builds its own `Set-Cookie` from it |
| routes | `RouterModule` | `SocketIOBearerController` (`@Controller('auth')`) can be mounted under another path |

## Not extensible

| Element | Reason |
|---|---|
| `RestSocketBridge` internals | `answer`, `responseOf`, `requestOf`, `adopt`, `activate`, `routesOf`, `contextCreatorOf` are `private` (`src/rest-socket.bridge.ts`) |
| `SocketIOBearerService` | not exported from the package entry: an application cannot inject it by its type |
| cookie name and attributes | `REFRESH_COOKIE` and `COOKIE_ATTRIBUTES` are constants (`src/socket-io-rest.interfaces.ts:14`, `src/refresh-cookie.ts:5`) |
| refresh/logout bodies and statuses | fixed in `SocketIOBearerController` |
| exception filters on the socket | not run; use `errorOf` |
