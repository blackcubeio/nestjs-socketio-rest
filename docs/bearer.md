# The bearer

The application keeps its tokens: how an access token is signed and checked, how a refresh token is stored and
exchanged. It gives two functions to the package, which applies them on REST and on the socket.

## The provider

```typescript
import { type ISocketIOBearer, SocketIOBearer } from '@blackcube/nestjs-socketio-rest';

@SocketIOBearer()
@Injectable()
export class SocketTokens implements ISocketIOBearer<IUserIdentity> {
    constructor(private readonly tokensService: TokensService) {}

    async verify(accessToken: string): Promise<IUserIdentity | null> {
        // the signature, the expiry, the account: the identity, or null
    }

    async refresh(refreshToken: string): Promise<string | null> {
        // the refresh token checked: a new access token, or null
    }
}
```

- One provider marked per application, in any module. Two: the application does not start.
- None: the guard refuses every request, `admit` refuses every socket.
- Synchronous or returning a Promise, both are awaited: `verify` can read the account in a database. A function that
  throws or rejects is a refusal.

## REST

```typescript
import { SocketIOBearerController, SocketIOBearerGuard } from '@blackcube/nestjs-socketio-rest';

@Module({
    controllers: [AuthController, ItemsController, SocketIOBearerController],
    providers: [
        SocketTokens,
        { provide: APP_GUARD, useClass: SocketIOBearerGuard },
    ],
})
export class ApiRestModule {}
```

| | |
|---|---|
| `SocketIOBearerGuard` | reads `Authorization: Bearer <token>`, gives the token to `verify`; valid: `request.user` is the identity; otherwise `401 { message: 'Unauthorized', statusCode: 401 }` |
| `@SocketIOBearerPublic()` | on a method or a controller: the guard lets the route through unchecked, `request.user` unset |
| `POST /auth/refresh` | reads the cookie `refreshToken`, gives it to `refresh`: `200 { token }`; no cookie: `401 { message: 'no_refresh', error: 'Unauthorized', statusCode: 401 }`; refused: `401 … 'invalid_refresh'` |
| `POST /auth/logout` | clears the cookie, `200 { ok: true }` |

The two routes are under the prefix of the application (`/api/auth/refresh`); `SocketIOBearerController` is marked
`@SocketIOBearerPublic()`. They are HTTP only. The cookie is read from the `Cookie` header: `cookie-parser` is not
needed. Only the first `refreshToken` of the header is read.

The guard can also sit on some controllers only: `@UseGuards(SocketIOBearerGuard)`.

## The login

The login stays the application's — its credentials, its accounts. Public, it sets the cookie:

```typescript
import { refreshCookie, SocketIOBearerPublic } from '@blackcube/nestjs-socketio-rest';

@SocketIOBearerPublic()
@Post('login')
@HttpCode(HttpStatus.OK)
async login(@Body() credentials: Credentials, @Res({ passthrough: true }) response: Response): Promise<{ token: string }> {
    const { accessToken, refreshToken, refreshExpiresAt } = await this.tokensService.signin(credentials);

    response.setHeader('Set-Cookie', refreshCookie(refreshToken, refreshExpiresAt));

    return { token: accessToken };
}
```

`refreshCookie(refreshToken, expiresAt: Date)`:
`refreshToken=<token>; Path=/; HttpOnly; Secure; SameSite=None; Expires=<expiresAt>`. `SameSite=None` and `Secure` let
a front served from another origin send it with its requests (`credentials: 'include'`).

## The socket

```
handshake  auth { token: A }         admit: verify(A) → valid: the socket presents A
message    get:/items/:id { id }     the request carries Authorization: Bearer A
           … A expires, the client refreshes, gets B …
message    get:/items/:id { id, __bearerToken: B }
                                      verify(B) → valid: the socket presents B, from this message on
message    get:/items/:id { id }     Authorization: Bearer B
```

- `admit(socket)` resolves `true` or `false`: it reads `socket.handshake.auth.token`; valid, the socket keeps the token
  and `socket.data.user` is the identity; absent, empty or not valid, `false`.
- On every message the token of the socket becomes `Authorization: Bearer <token>`, over an `authorization` given by
  `headersOf`. The guards — `SocketIOBearerGuard` first — read it as on REST; a route marked `@SocketIOBearerPublic()`
  passes on the socket too.
- A message that carries `__bearerToken` has it checked **before** being served. Valid, it is the token of the socket
  from this message on; not valid, the current token stays and a warning is logged.

A long-lived socket follows the refresh without reconnecting.
