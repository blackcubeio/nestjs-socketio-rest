# nestjs-socketio-rest — Routes on the socket

File: `src/rest-socket.bridge.ts`. Values marked "measured" were read on a running application on 2026-12-17.

## Discovery

| Step | Where |
|---|---|
| controllers of `options.include`, all when absent (`DiscoveryService.getControllers`) | `:172` |
| a method is served when `@SocketIOEnable()` is on it or on its controller | `:427-431` |
| verb from `@Get/@Post/@Put/@Patch/@Delete`; any other method: no route | `:17-23`, `:342-346` |
| one route per path: controller paths × method paths, `/` trimmed, empty segments dropped | `:413-425` |
| status: `@HttpCode`, else 201 for POST, 200 otherwise | `:347` |
| duplicates → `Error('RestSocketBridge: channels declared twice: <channels>')` | `:191-193` |
| log: `<n> channels served: <channels>` | `:196` |

`bridge.channels` lists them, in the order of their controllers.

## `serve(socket)`

One `socket.on(channel, …)` per route (`:220-226`): the middlewares of the socket (`socket.use`) see every message. A
message that is a function is taken as the ack (`:223`); without an ack the answer is computed and dropped (`:232-234`).

## The request made of a message

`IRestSocketRequest` (`:28-36`), built by `requestOf` (`:298-335`):

| Field | Value |
|---|---|
| `method` | the verb in uppercase |
| `path` | `options.prefix` + the path, `:name` replaced by `encodeURIComponent(param)` |
| `params` | each `:name` of the path taken out of the message; string or number → string, anything else → `''` |
| `query` | the rest of the message for GET and DELETE, `{}` otherwise |
| `body` | the rest of the message for POST, PUT, PATCH, `{}` otherwise |
| `headers` | `options.headersOf(socket)` with lowercased names, then `authorization: Bearer <token of the socket>` when the socket has one |
| `user` | free; `SocketIOBearerGuard` sets it |

`__bearerToken` is deleted before (`:307`). A message that is not an object is `{}`.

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

| Enhancer | On the socket |
|---|---|
| global guards (`useGlobalGuards`, `APP_GUARD`) | run first (`:385`) |
| `@UseGuards` on the controller, then on the method | run next, instances from the module of the controller (`:386-387`, `:393-411`); a class missing there → the application does not start |
| a guard returning `false` | `ForbiddenException('Forbidden resource')` (`:288-292`) |
| global pipes, global interceptors (`APP_PIPE`, `APP_INTERCEPTOR` included) | run (`ExternalContextCreator`, `:349-359`); `APP_INTERCEPTOR` measured |
| a parameter pipe as an instance, `new ParseIntPipe()` | runs — measured: `'42'` → `42`, `'x'` → 400 `Validation failed (numeric string is expected)` |
| a parameter pipe as a class, `ParseIntPipe` | does not run, no error — measured: `'42'` stays a string, `'x'` reaches the method |
| `@UsePipes`, `@UseInterceptors` on a controller | not carried |
| exception filters (`@UseFilters`, `APP_FILTER`) | not run (`filters: false`, `:357`) |

## Answers

`ISocketIORestResponse` (`src/socket-io-rest.interfaces.ts:35-39`): `{ statusCode, headers, body }`.

| Outcome | Ack (measured) |
|---|---|
| the method returns | `{ statusCode: <route status>, headers: <setHeader calls>, body }` |
| the method returns nothing (`@HttpCode(204)`) | `{ statusCode: 204, headers: {} }` — no `body` key |
| `HttpException` | `{ statusCode, headers: { 'content-type': 'application/json' }, body: <getResponse()> }` — e.g. `{ message: 'Unknown item.', error: 'Not Found', statusCode: 404 }`; a string response becomes `{ statusCode, message }` (`:94-101`) |
| guard `false` | `403`, body `{ message: 'Forbidden resource', error: 'Forbidden', statusCode: 403 }` |
| anything else | `500`, body `{ statusCode: 500, message: 'Internal server error' }` (`:102-107`) |
| `options.errorOf` given | its return replaces the default for every failure (`:253`) |

A status ≥ 500 is logged with the stack (`:255-257`).
