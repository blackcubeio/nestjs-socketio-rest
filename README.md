# @blackcube/nestjs-socketio-rest

Write a REST route once, serve it on Socket.IO too.

NestJS bridge: the REST routes marked `@SocketIOEnable()` are served on Socket.IO by the same controller methods,
through Nest — the same guards, the same pipes, the same interceptors, the same answers.

One gateway serves them all: one `connection` listener on the namespace, whatever the number of routes, and one
listener per channel on each socket.

Documentation: [docs/](docs/index.md) for developers, [llm-doc/](llm-doc/index.md) for LLMs.

## One route, two modes

| | REST | Socket.IO |
|---|---|---|
| Request | `GET /api/items/12` | `emit('get:/items/:id', { id: 12 }, ack)` |
| With a query | `GET /api/items?status=open` | `emit('get:/items', { status: 'open' }, ack)` |
| Answer | `200` and its body | the ack: `{ "statusCode": 200, "headers": {}, "body": … }` |

The channel is the path template (`get:/items/:id`), never the path of one resource (`get:/items/12`): one channel
per route, whatever the number of ids. The path parameters and the query travel in the message.

With [`@blackcube/aurelia-api`](https://github.com/blackcubeio/aurelia-api) the client writes the call once:

```typescript
api.url('/items/:id', { id: 12 }).get<Item>()
```

On its HTTP transport the URL is filled (`GET /api/items/12`). On its Socket.IO transport the template is the channel
and the parameters go in the message. The application chooses the transports and their order; the code of the call
does not change.

## Installation

```bash
npm install @blackcube/nestjs-socketio-rest
```

Peer dependencies: `@nestjs/common` and `@nestjs/core` `^12.1.3`, `socket.io` `^4.8.4`.

## Mark the routes

On a controller, every route of it; on a method, that route only. A route nobody marked stays HTTP only
(an authentication, the bytes of a file).

```typescript
import { SocketIOEnable } from '@blackcube/nestjs-socketio-rest';

@SocketIOEnable()
@Controller('items')
export class ItemsController {
    @Get(':id')
    get(@Param('id') id: string): Promise<IItem> { /* … */ }
}

@Controller('users')
export class UsersController {
    @SocketIOEnable()
    @Get()
    list(): Promise<IUser[]> { /* … */ }

    @Post('avatar')            // HTTP only
    upload(): Promise<void> { /* … */ }
}
```

## The bearer

The application marks the provider that holds its access tokens with `@SocketIOBearer()` — `verify`, `refresh` — and
the package does the rest, the same way on REST and on the socket.

```typescript
import { type ISocketIOBearer, SocketIOBearer, SocketIOBearerController, SocketIOBearerGuard, SocketIOBearerPublic, refreshCookie } from '@blackcube/nestjs-socketio-rest';

@SocketIOBearer()
@Injectable()
export class SocketTokens implements ISocketIOBearer<IUserIdentity> {
    constructor(private readonly tokensService: TokensService) {}

    async verify(accessToken: string): Promise<IUserIdentity | null> { /* signature, expiry, account */ }
    async refresh(refreshToken: string): Promise<string | null> { /* a new access token */ }
}

@SocketIOEnable()
@Controller('items')
export class ItemsController { /* request.user is the identity verify gave */ }

@Controller('auth')
export class AuthController {
    @SocketIOBearerPublic()              // open behind the global guard
    @Post('login')
    login(/* … */) { /* sets refreshCookie(…), answers { token } */ }
}

@Module({
    controllers: [ItemsController, AuthController, SocketIOBearerController],   // POST /auth/refresh, POST /auth/logout
    providers: [SocketTokens, { provide: APP_GUARD, useClass: SocketIOBearerGuard }],
})
export class ApiRestModule {}
```

| | |
|---|---|
| `verify`, `refresh` | synchronous or returning a Promise: both are awaited; a throw or a rejection is a refusal |
| `SocketIOBearerGuard` | the `Authorization: Bearer` of a request checked by `verify`, its identity put on it (`request.user`); otherwise `401 { message: "Unauthorized", statusCode: 401 }`; as `APP_GUARD` or `@UseGuards` per controller |
| `@SocketIOBearerPublic()` | on a method or a controller: the guard lets it through unchecked; `SocketIOBearerController` carries it |
| `POST /auth/refresh` | reads the httpOnly cookie `refreshToken` (no `cookie-parser` needed), answers `{ token }` made by `refresh`; without the cookie `401 no_refresh`, refused `401 invalid_refresh` |
| `POST /auth/logout` | clears the cookie, answers `{ ok: true }` |
| `refreshCookie(refreshToken, expiresAt)` | the `Set-Cookie` the login of the application sets: httpOnly, `SameSite=None`, `Secure`, on `/`, expiring with the token |

On the socket, the gateway admits a socket by `admit`, which resolves `true` or `false` (the token of its handshake
checked by `verify`, its identity in `socket.data.user`); each message presents that token as `Authorization: Bearer`, and the refreshed one a message
carries in `__bearerToken` is adopted when `verify` accepts it — a long-lived socket follows the refresh without
reconnecting. A refused one leaves the current token in place. Without a provider marked `@SocketIOBearer()`, `admit`
refuses every socket. Two marked: the application does not start.

## Serve them

Import the module once (it is global), admit a socket by `admit` in the middleware of the gateway, call `serve` at the
connection. The gateway keeps its namespace.

```typescript
import { RestSocketBridge, SocketIORestModule } from '@blackcube/nestjs-socketio-rest';

@WebSocketGateway({ namespace: '/app', transports: ['websocket'] })
export class AppGateway implements OnGatewayInit, OnGatewayConnection {
    constructor(private readonly bridge: RestSocketBridge) {}

    afterInit(namespace: Namespace): void {
        namespace.use((socket, next) => {
            void this.bridge.admit(socket).then((admitted) => {
                if (admitted === true) {
                    next();
                } else {
                    next(new Error('Unauthorized'));   // the client gets connect_error
                }
            });
        });
    }

    handleConnection(socket: Socket): void {
        this.bridge.serve(socket);
    }
}

@Module({
    imports: [
        SocketIORestModule.forRoot({
            include: [ApiRestModule],
            prefix: '/api',
        }),
    ],
    providers: [AppGateway],
})
export class ApiWsModule {}
```

| Option | |
|---|---|
| `include` | the modules whose controllers are read — every controller when absent |
| `prefix` | the prefix the REST routes are served under: the `path` of the request carries it, the channel does not |
| `headersOf(socket)` | other headers of the request made of a message — read by the guards as on REST; the `authorization` of the bearer wins |
| `errorOf(error, channel)` | the answer of a failure — by default the status and the response of an `HttpException`, 500 otherwise |

The guards run as on REST, in the order of REST: the global ones (`main.ts`, `APP_GUARD`), then the controller's and
the method's (`@UseGuards`), resolved from the module of the controller. The pipes and the interceptors run as on REST
too: the global ones (`main.ts`, `APP_PIPE`, `APP_INTERCEPTOR`), the controller's and the method's (`@UsePipes`,
`@UseInterceptors`), the pipes of a parameter, as classes or instances. The routes are read at `onApplicationBootstrap`.

## The protocol

| | |
|---|---|
| Channel | `<verb>:<path>`: the HTTP method in lowercase, the REST path template without its prefix — `get:/items/:id` |
| Handshake | `auth: { token }` — the access token, checked by `admit` |
| Message | an object: the path parameters (`id`) and the rest — the query of a `GET`, the body otherwise; `__bearerToken` (a refreshed access token) is adopted and taken out |
| Answer | the ack, as an HTTP response: `{ "statusCode": 200, "headers": {}, "body": … }`; the headers a route writes (`@Res({ passthrough: true })`) are in `headers` |

A route declared on several paths answers each of their channels. Two routes on the same channel: the application does
not start.

The channels are bound with `socket.on`, not `onAny`: they go through the middlewares of the socket (`socket.use`).

## Related packages

| Package | |
|---|---|
| [`axum-socketio-rest`](https://crates.io/crates/axum-socketio-rest) ([GitHub](https://github.com/blackcubeio/axum-socketio-rest)) | the same bridge for axum: same channels, same messages, same answers |
| [`@blackcube/aurelia-api`](https://www.npmjs.com/package/@blackcube/aurelia-api) ([GitHub](https://github.com/blackcubeio/aurelia-api)) | the Aurelia 2 client: its Socket.io transport sends `<verb>:<path>` and reads the ack as an HTTP response; `AuthReconnectCodec` refreshes the token and carries it in `__bearerToken` |

## Scripts

```bash
npm run build   # dist/: CommonJS, ES module, declarations
npm test        # a real NestJS application and a real Socket.IO client
```

## License

BSD-3-Clause — see [LICENSE.md](LICENSE.md).
