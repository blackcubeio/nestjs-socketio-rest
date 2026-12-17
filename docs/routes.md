# Routes on the socket

## Which routes are served

A route is served on the socket when `@SocketIOEnable()` is on its method or on its controller. The bridge reads them
once the application is assembled (`onApplicationBootstrap`), among the controllers of `include` — all of them when the
option is absent.

| Declared on REST | On the socket |
|---|---|
| `@Get`, `@Post`, `@Put`, `@Patch`, `@Delete` | one channel per path |
| `@All`, `@Head`, `@Options`, `@Search` | not served |
| `@Get(['cats', 'dogs'])`, or a controller on several paths | one channel per path: `get:/cats`, `get:/dogs` |
| a route not marked | not served: no listener, a message gets no ack |

Two routes on the same channel: the application does not start
(`RestSocketBridge: channels declared twice: get:/same`).

## From a message to a request

A message is an object. The bridge makes of it the request the REST route would have received:

| Request | Made of |
|---|---|
| `params` | the fields named by the path (`:id`); a string or a number, as a string; anything else, `''` |
| `path` | `prefix` + the path, its parameters URI-encoded: `/api/items/a` |
| `query` | the other fields, for `GET` and `DELETE` |
| `body` | the other fields, for `POST`, `PUT`, `PATCH` |
| `headers` | `headersOf(socket)`, names in lowercase, then `authorization: Bearer <token of the socket>` |
| `method` | the verb in uppercase |

`__bearerToken` is taken out before: it reaches neither the query nor the body.

The arguments a route reads: `@Req()`, `@Res({ passthrough: true })`, `@Body()`, `@Query()`, `@Param()`, `@Headers()`,
and the decorators of the application made with `createParamDecorator` (they receive the request above). A route that
reads anything else — an uploaded file, the session, the IP — is not one to mark.

## Guards

The guards run as on REST and in the order of REST:

1. the global ones — `useGlobalGuards()` in `main.ts`, `APP_GUARD`;
2. the controller's — `@UseGuards` on the class;
3. the method's — `@UseGuards` on the method.

A guard class given to `@UseGuards` is taken from the module of the controller, where Nest instantiated it. A guard
that answers `false` gives the 403 of Nest, `{ statusCode: 403, message: 'Forbidden resource', error: 'Forbidden' }`;
a guard that throws gives its own exception.

## Pipes and interceptors

The global ones run: `useGlobalPipes()`, `useGlobalInterceptors()`, `APP_PIPE`, `APP_INTERCEPTOR`. A `@UsePipes` or a
`@UseInterceptors` on a controller is not carried.

A pipe on a parameter runs when it is given as an **instance**, and is skipped without a word when it is given as a
**class**:

| Declared | On the socket |
|---|---|
| `@Param('n', new ParseIntPipe()) n: number` | runs: `{ n: '42' }` gives `42`, `{ n: 'x' }` gives `400 Validation failed (numeric string is expected)` |
| `@Param('n', ParseIntPipe) n: number` | skipped: `n` is the string `'42'`, `{ n: 'x' }` reaches the method |

On a route served on the socket, give parameter pipes as instances.

## Answers

| Route | Ack |
|---|---|
| returns a value | `{ statusCode, headers, body }`: the status of `@HttpCode`, 201 for a `POST` otherwise 200; the headers the route set on `@Res({ passthrough: true })` |
| returns nothing | the same, without `body`: `{ statusCode: 204, headers: {} }` |
| throws an `HttpException` | its status and its response: `{ statusCode: 404, headers: { 'content-type': 'application/json' }, body: { statusCode: 404, message: 'Unknown item.', error: 'Not Found' } }` |
| throws anything else | 500, `{ statusCode: 500, message: 'Internal server error' }`, logged with its stack |

Exception filters (`@UseFilters`, `APP_FILTER`) do not run on the socket: the `errorOf` option is the place to shape a
failure.

```typescript
SocketIORestModule.forRoot({
    errorOf: (error, channel) => ({ statusCode: 418, headers: {}, body: { channel } }),
});
```

A message sent without an ack is served all the same; its answer is dropped.

## The middlewares of the socket

The channels are bound with `socket.on`, one listener per channel: a middleware of the socket (`socket.use`) sees every
message before the route.
