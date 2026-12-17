# nestjs-socketio-rest — Routes on the socket

File: `src/rest-socket.bridge.ts`. Values marked "measured" were read on a running application on 2026-12-17.

## Discovery

| Step | Where |
|---|---|
| controllers of `options.include`, all when absent (`DiscoveryService.getControllers`) | `:173` |
| a method is served when `@SocketIOEnable()` is on it or on its controller | `:445-448` |
| verb from `@Get/@Post/@Put/@Patch/@Delete`; any other method: no route | `:17-23`, `:343-347` |
| one route per path: controller paths × method paths, `/` trimmed, empty segments dropped | `:430-442` |
| status: `@HttpCode`, else 201 for POST, 200 otherwise | `:348` |
| duplicates → `Error('RestSocketBridge: channels declared twice: <channels>')` | `:192-194` |
| log: `<n> channels served: <channels>` | `:197` |

`bridge.channels` lists them, in the order of their controllers.

## `serve(socket)`

One `socket.on(channel, …)` per route (`:221-227`): the middlewares of the socket (`socket.use`) see every message. A
message that is a function is taken as the ack (`:224`); without an ack the answer is computed and dropped (`:233-235`).

## The request made of a message

`IRestSocketRequest` (`:28-36`), built by `requestOf` (`:299-336`):

| Field | Value |
|---|---|
| `method` | the verb in uppercase |
| `path` | `options.prefix` + the path, `:name` replaced by `encodeURIComponent(param)` |
| `params` | each `:name` of the path taken out of the message; string or number → string, anything else → `''` |
| `query` | the rest of the message for GET, as is, `{}` otherwise |
| `body` | the rest of the message for POST, PUT, PATCH, DELETE, `{}` otherwise |
| `headers` | `options.headersOf(socket)` with lowercased names, then `authorization: Bearer <token of the socket>` when the socket has one |
| `user` | free; `SocketIOBearerGuard` sets it |

`__bearerToken` is deleted before (`:308`). A message that is not an object is `{}`.

## Arguments a route can read

`PARAMS_FACTORY` (`:66-87`):

| Decorator | Value |
|---|---|
| `@Req()` | the request above |
| `@Res({ passthrough: true })` | an object with `setHeader(name, value)`; the headers land in the ack (`:39-47`) |
| `@Body(key?)`, `@Query(key?)`, `@Param(key?)` | the field, or the whole object |
| `@Headers(key?)` | the header (key lowercased), or all of them |
| `createParamDecorator` of the application | receives the context; `switchToHttp().getRequest()` is the request above |
| anything else (`@Ip`, `@Session`, `@UploadedFile`…) | `undefined` |

## Enhancers

The handler is made by Nest's `ExternalContextCreator` (`:350-360`), told the module of the controller
(`contextCreatorOf`, `:386-396`): on its own it looks for the module among the providers, finds none for a controller,
and drops every enhancer given as a class.

| Enhancer | On the socket |
|---|---|
| global guards (`useGlobalGuards`, `APP_GUARD`) | run first (`:402`) |
| `@UseGuards` on the controller, then on the method | run next, instances from the module of the controller (`:403-404`, `:410-428`); a class missing there → the application does not start |
| a guard returning `false` | `ForbiddenException('Forbidden resource')` (`:288-294`) |
| global pipes, global interceptors (`APP_PIPE`, `APP_INTERCEPTOR` included) | run; `APP_INTERCEPTOR` measured |
| `@UsePipes`, `@UseInterceptors` on the controller or the method, as classes | run — measured (spec `PipedController`): the trimming pipe and the stamping interceptor apply as on REST |
| a parameter pipe, class or instance (`ParseIntPipe`, `new ParseIntPipe()`) | runs — measured: `{ n: '42' }` → `42`, `{ n: 'x' }` → 400 `Validation failed (numeric string is expected)` |
| exception filters (`@UseFilters`, `APP_FILTER`) | not run (`filters: false`, `:358`) |

## Answers

`ISocketIORestResponse` (`src/socket-io-rest.interfaces.ts:36-40`): `{ statusCode, headers, body }`.

| Outcome | Ack (measured) |
|---|---|
| the method returns | `{ statusCode: <route status>, headers: <setHeader calls>, body }` |
| the method returns nothing (`@HttpCode(204)`) | `{ statusCode: 204, headers: {} }` — no `body` key |
| `HttpException` | `{ statusCode, headers: { 'content-type': 'application/json' }, body: <getResponse()> }` — e.g. `{ message: 'Unknown item.', error: 'Not Found', statusCode: 404 }`; a string response becomes `{ statusCode, message }` (`:94-101`) |
| guard `false` | `403`, body `{ message: 'Forbidden resource', error: 'Forbidden', statusCode: 403 }` |
| anything else | `500`, body `{ statusCode: 500, message: 'Internal server error' }` (`:102-107`) |
| `options.errorOf` given | its return replaces the default for every failure (`:254`) |

A status ≥ 500 is logged with the stack (`:256-258`).
