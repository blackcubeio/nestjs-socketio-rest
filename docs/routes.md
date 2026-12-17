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
| `query` | the other fields, for `GET`, as they are (a list, an object stay one) |
| `body` | the other fields, for `POST`, `PUT`, `PATCH`, `DELETE` |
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

They run as on REST, resolved from the module of the controller:

- the global ones — `useGlobalPipes()`, `useGlobalInterceptors()`, `APP_PIPE`, `APP_INTERCEPTOR`;
- `@UsePipes` and `@UseInterceptors` on the controller and on the method;
- the pipes of a parameter, given as a class or as an instance.

```typescript
@SocketIOEnable()
@UseInterceptors(StampInterceptor)
@Controller('piped')
export class PipedController {
    @Get(':n')
    get(@Param('n', ParseIntPipe) n: number): unknown { /* … */ }
}
```

`{ n: '42' }` reaches the method as the number `42`; `{ n: 'x' }` gives
`400 Validation failed (numeric string is expected)` — the same as `GET /api/piped/x`.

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
