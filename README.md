# @blackcube/nestjs-socketio-rest

NestJS bridge: the REST routes marked `@SocketIOEnable()` are served on Socket.IO by the same controller methods,
through Nest — the same guards, the same pipes, the same interceptors, the same answers.

One gateway serves them all: one `connection` listener on the namespace, whatever the number of routes, and one
listener per channel on each socket.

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

## Serve them

Import the module where the gateway lives, call `serve` at the connection. The gateway keeps its namespace and its
handshake.

```typescript
import { RestSocketBridge, SocketIORestModule } from '@blackcube/nestjs-socketio-rest';

@WebSocketGateway({ namespace: '/app', transports: ['websocket'] })
export class AppGateway implements OnGatewayConnection {
    constructor(private readonly bridge: RestSocketBridge) {}

    handleConnection(socket: Socket): void {
        this.bridge.serve(socket);
    }
}

@Module({
    imports: [
        SocketIORestModule.forRoot({
            include: [ApiRestModule],
            prefix: '/api',
            headersOf: (socket) => ({ authorization: `Bearer ${socket.handshake.auth.token}` }),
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
| `headersOf(socket)` | the headers of the request made of a message — read by the guards as on REST |
| `errorOf(error, channel)` | the answer of a failure — by default the status and the response of an `HttpException`, 500 otherwise |

The guards run as on REST, in the order of REST: the global ones (`main.ts`, `APP_GUARD`), then the controller's and
the method's (`@UseGuards`), resolved from the module of the controller. The pipes and the interceptors carried are the
global ones (`main.ts`, `APP_PIPE`, `APP_INTERCEPTOR`): a `@UsePipes` or a `@UseInterceptors` on a controller is not.
The routes are read at `onApplicationBootstrap`.

## The protocol

| | |
|---|---|
| Channel | `<verb>:<path>`: the HTTP method in lowercase, the REST path template without its prefix — `get:/items/:id` |
| Message | an object: the path parameters (`id`) and the rest — the query of a `GET` or a `DELETE`, the body otherwise |
| Answer | the ack, as an HTTP response: `{ "statusCode": 200, "headers": {}, "body": … }`; the headers a route writes (`@Res({ passthrough: true })`) are in `headers` |

A route declared on several paths answers each of their channels. Two routes on the same channel: the application does
not start.

The channels are bound with `socket.on`, not `onAny`: they go through the middlewares of the socket (`socket.use`),
where an application can check its token at every message.

## Scripts

```bash
npm run build   # dist/: CommonJS, ES module, declarations
npm test        # a real NestJS application and a real Socket.IO client
```
