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

    verify(accessToken: string): IUserIdentity | null {
        // the signature, the expiry: the identity, or null
    }

    refresh(refreshToken: string): string | null {
        // the refresh token checked: a new access token, or null
    }
}
```

- One provider marked per application, in any module. Two: the application does not start.
- None: the guard refuses every request, `admit` refuses every socket.
- Both functions are **synchronous**. A `verify` that throws is a refusal, so is a `refresh` that throws.

## REST

```typescript
import { SocketIOBearerController, SocketIOBearerGuard } from '@blackcube/nestjs-socketio-rest';

@UseGuards(SocketIOBearerGuard)
@SocketIOEnable()
@Controller('items')
export class ItemsController { /* request.user is the identity verify returned */ }

@Module({
    controllers: [AuthController, ItemsController, SocketIOBearerController],
    providers: [SocketTokens],
})
export class ApiRestModule {}
```

| | |
|---|---|
| `SocketIOBearerGuard` | reads `Authorization: Bearer <token>`, gives the token to `verify`; valid: `request.user` is the identity; otherwise `401 { message: 'Unauthorized', statusCode: 401 }` |
| `POST /auth/refresh` | reads the cookie `refreshToken`, gives it to `refresh`: `200 { token }`; no cookie: `401 { message: 'no_refresh', error: 'Unauthorized', statusCode: 401 }`; refused: `401 … 'invalid_refresh'` |
| `POST /auth/logout` | clears the cookie, `200 { ok: true }` |

The two routes are under the prefix of the application (`/api/auth/refresh`) and stay public with the guard as
`APP_GUARD`. They are HTTP only. The cookie is read from the `Cookie` header: `cookie-parser` is not needed. Only the
first `refreshToken` of the header is read.

As `APP_GUARD`, the guard covers every route except these two — the login of the application too. An application with
its own login places the guard per controller instead:

```typescript
@UseGuards(SocketIOBearerGuard)
@SocketIOEnable()
@Controller('items')
export class ItemsController { /* … */ }
```

## The login

The login stays the application's — its credentials, its accounts. It sets the cookie:

```typescript
import { refreshCookie } from '@blackcube/nestjs-socketio-rest';

@Post('login')
@HttpCode(HttpStatus.OK)
login(@Body() credentials: Credentials, @Res({ passthrough: true }) response: Response): { token: string } {
    const { accessToken, refreshToken, refreshExpiresAt } = this.tokensService.signin(credentials);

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

- `admit(socket)` reads `socket.handshake.auth.token`: valid, the socket keeps the token and `socket.data.user` is the
  identity; absent, empty or not valid, `false`.
- On every message the token of the socket becomes `Authorization: Bearer <token>`, over an `authorization` given by
  `headersOf`. The guards — `SocketIOBearerGuard` first — read it as on REST.
- A message that carries `__bearerToken` has it checked **before** being served. Valid, it is the token of the socket
  from this message on; not valid, the current token stays and a warning is logged.

A long-lived socket follows the refresh without reconnecting.
