# nestjs-socketio-rest — Integration

## Split

- Package: the bridge, the decorators, the guard, the refresh/logout controller, the cookie. No configuration file, no
  environment variable.
- Application: marks its routes; writes one gateway (namespace, CORS, `admit`, `serve`); writes one provider
  `ISocketIOBearer` on its own token service; lists `SocketIOBearerController` in a module and places
  `SocketIOBearerGuard`; writes its login and sets `refreshCookie`.

## Installation

```bash
npm install @blackcube/nestjs-socketio-rest
npm install @nestjs/websockets @nestjs/platform-socket.io socket.io    # the gateway, if not there yet
```

## What the application provides

```typescript
// main.ts
app.setGlobalPrefix('api');
app.useWebSocketAdapter(new IoAdapter(app));

// api-ws.module.ts
SocketIORestModule.forRoot({ include: [ApiRestModule], prefix: '/api' })

// api-rest.module.ts
@Module({
    controllers: [ItemsController, AuthController, SocketIOBearerController],   // ItemsController: @UseGuards(SocketIOBearerGuard)
    providers: [TokensService, SocketTokens],
})

// socket-tokens.ts
@SocketIOBearer()
@Injectable()
export class SocketTokens implements ISocketIOBearer<IUserIdentity> {
    constructor(private readonly tokensService: TokensService) {}
    verify(accessToken: string): IUserIdentity | null { /* synchronous */ }
    refresh(refreshToken: string): string | null { /* synchronous */ }
}

// app.gateway.ts
afterInit(namespace: Namespace): void {
    namespace.use((socket, next) => (this.bridge.admit(socket) === true ? next() : next(new Error('Unauthorized'))));
}
handleConnection(socket: Socket): void {
    this.bridge.serve(socket);
}
```

| Element | Note |
|---|---|
| `prefix` | the one REST serves under; the request made of a message carries it |
| `include` | the modules of the controllers to read; limit it to the API modules |
| the login route | HTTP only (not marked) and public. `SocketIOBearerGuard` as `APP_GUARD` guards every route but `SocketIOBearerController` (`src/socket-io-bearer.guard.ts:25`), the login included: with a login, guard per controller with `@UseGuards(SocketIOBearerGuard)` |
| `SocketIOBearerController` | listed in a module covered by the global prefix |
| CORS | the HTTP CORS must allow credentials for the cookie (`credentials: true`, an explicit origin) |

## Build

| Script (`package.json:49-55`) | Does |
|---|---|
| `npm run build` | `rimraf ./dist`, `tsc --emitDeclarationOnly`, `rollup -c`: `dist/index.cjs`, `dist/index.es.js`, `dist/types/` |
| `npm test` | Jest in ES-module mode (`node --experimental-vm-modules`) |

## Tests

- `src/rest-socket.bridge.spec.ts`: a real NestJS application on Express, its global prefix and a strict
  `ValidationPipe`, `SocketIOBearerGuard` as `APP_GUARD`, a gateway admitting by `admit`, a real `socket.io-client`
  and `fetch`. No mock. On 2026-12-17: 23 passed.
- The test bearer accepts the empty token: the specs prove the package never presents it.
