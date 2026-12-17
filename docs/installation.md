# Installation

## npm

```bash
npm install @blackcube/nestjs-socketio-rest
```

Peer dependencies: `@nestjs/common` and `@nestjs/core` `^12.1.3`, `socket.io` `^4.8.4`. The gateway itself needs
`@nestjs/websockets` and `@nestjs/platform-socket.io`, as any NestJS gateway.

## Import the module

Once, in the module of the gateway. The module is global: the guard and the refresh controller are usable from every
module of the application.

```typescript
import { SocketIORestModule } from '@blackcube/nestjs-socketio-rest';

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
| `include` | the modules whose controllers are read — every controller of the application when absent |
| `prefix` | the prefix the REST routes are served under (`setGlobalPrefix`, `RouterModule`): the request made of a message carries it in its `path`, the channel does not |
| `headersOf(socket)` | headers given to every request made of a message, read by the guards as on REST — the `authorization` of the bearer wins over one given here |
| `errorOf(error, channel)` | the answer of a failure — by default the status and the response of an `HttpException`, 500 otherwise |

## Write the gateway

```typescript
import { RestSocketBridge } from '@blackcube/nestjs-socketio-rest';

@WebSocketGateway({ namespace: '/app', transports: ['websocket'] })
export class AppGateway implements OnGatewayInit, OnGatewayConnection {
    constructor(private readonly bridge: RestSocketBridge) {}

    afterInit(namespace: Namespace): void {
        namespace.use((socket, next) => {
            void this.bridge.admit(socket).then((admitted) => {
                if (admitted === true) {
                    next();
                } else {
                    next(new Error('Unauthorized'));
                }
            });
        });
    }

    handleConnection(socket: Socket): void {
        this.bridge.serve(socket);
    }
}
```

The gateway keeps its namespace, its transports and its CORS. `admit` needs a provider marked `@SocketIOBearer()`
([bearer.md](bearer.md)); an application without one leaves `afterInit` out and admits its sockets as it wants.

## Mark the routes

```typescript
import { SocketIOEnable } from '@blackcube/nestjs-socketio-rest';

@SocketIOEnable()
@Controller('items')
export class ItemsController {
    @Get(':id')
    get(@Param('id') id: string): Promise<IItem> { /* … */ }
}
```

## Verifying the installation

At startup the bridge logs the channels it serves:

```
[RestSocketBridge] 1 channels served: get:/items/:id
```

Then, from a client:

```typescript
const socket = io('http://localhost:3000/app', { transports: ['websocket'], auth: { token } });
const answer = await socket.emitWithAck('get:/items/:id', { id: 'a' });
// { statusCode: 200, headers: {}, body: { … } }
```

The same body as `GET /api/items/a` confirms the wiring.
