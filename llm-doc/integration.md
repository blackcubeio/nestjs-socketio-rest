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
    controllers: [ItemsController, AuthController, SocketIOBearerController],   // AuthController.login: @SocketIOBearerPublic()
    providers: [TokensService, SocketTokens, { provide: APP_GUARD, useClass: SocketIOBearerGuard }],
})

// socket-tokens.ts
@SocketIOBearer()
@Injectable()
export class SocketTokens implements ISocketIOBearer<IUserIdentity> {
    constructor(private readonly tokensService: TokensService) {}
    async verify(accessToken: string): Promise<IUserIdentity | null> { /* synchronous or not */ }
    async refresh(refreshToken: string): Promise<string | null> { /* synchronous or not */ }
}

// app.gateway.ts
afterInit(namespace: Namespace): void {
    namespace.use((socket, next) => {
        void this.bridge.admit(socket).then((admitted) => (admitted === true ? next() : next(new Error('Unauthorized'))));
    });
}
handleConnection(socket: Socket): void {
    this.bridge.serve(socket);
}
```

| Element | Note |
|---|---|
| `prefix` | the one REST serves under; the request made of a message carries it |
| `include` | the modules of the controllers to read; limit it to the API modules |
| the login route | HTTP only (not marked), `@SocketIOBearerPublic()` on it when the guard is `APP_GUARD` |
| the guard | `APP_GUARD` (every route, public ones marked), or `@UseGuards(SocketIOBearerGuard)` per controller |
| `SocketIOBearerController` | listed in a module covered by the global prefix |
| CORS | the HTTP CORS must allow credentials for the cookie (`credentials: true`, an explicit origin), and expose the headers the client reads: `X-Pagination-*`, `Vary` |

## Build

| Script (`package.json:49-55`) | Does |
|---|---|
| `npm run build` | `rimraf ./dist`, `tsc --emitDeclarationOnly`, `rollup -c`: `dist/index.cjs`, `dist/index.es.js`, `dist/types/` |
| `npm test` | Jest in ES-module mode (`node --experimental-vm-modules`) |

## Tests

- `src/rest-socket.bridge.spec.ts`: a real NestJS application on Express, its global prefix and a strict
  `ValidationPipe`, `SocketIOBearerGuard` as `APP_GUARD`, a gateway admitting by `admit`, a real `socket.io-client`
  and `fetch`. No mock. On 2026-12-17: 27 passed.
- The test bearer is asynchronous (`Tokens`), a synchronous one (`SyncTokens`) runs the same cases; both accept the
  empty token: the specs prove the package never presents it.
- The client side: `@blackcube/aurelia-api` runs its own tests, in Chromium, against an application on this package
  (`test/server/main.ts` there), on both transports.
