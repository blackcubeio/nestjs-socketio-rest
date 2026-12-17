# Documentation — @blackcube/nestjs-socketio-rest

The REST routes of a NestJS application served on Socket.IO by the same controller methods, and the access token of
the application checked the same way on both.

## What this package gives you

```
            HTTP                                   Socket.IO
  GET /api/items/a                      emit('get:/items/:id', { id: 'a' }, ack)
  Authorization: Bearer …               handshake auth { token }
            │                                         │
            │                          RestSocketBridge (admit, serve)
            │                          the message made into a request
            ▼                                         ▼
  ┌─────────────────────────────────────────────────────────────┐
  │  the guards (global, controller, method) — SocketIOBearerGuard │
  │  the global pipes and interceptors                          │
  │  ItemsController.get(id)       ← one method, written once    │
  └─────────────────────────────────────────────────────────────┘
            │                                         │
  200 { … }                             ack { statusCode: 200, headers: {}, body: { … } }
```

Two parts, usable together or apart:

- **The bridge** — `@SocketIOEnable()` marks the routes; `RestSocketBridge.serve(socket)` binds their channels on a
  socket. No route is written twice, no logic lives in the gateway.
- **The bearer** — `@SocketIOBearer()` marks the provider that holds the tokens of the application (`verify`,
  `refresh`). The package brings the guard, the refresh and logout routes, the cookie, the admission of a socket and
  the adoption of a refreshed token.

## Contents

| File | Topic |
|---|---|
| [installation.md](installation.md) | Install, import the module, write the gateway |
| [routes.md](routes.md) | Which routes are served, how a message becomes a request, guards, pipes, errors |
| [bearer.md](bearer.md) | The token of the application, from the login to a long-lived socket |
| [protocol.md](protocol.md) | What travels between a client and the server, and the client side (`@blackcube/aurelia-api`) |

## When to use what

| You want to… | Use |
|---|---|
| Serve a REST route on the socket too | `@SocketIOEnable()` on its method, or on its controller for all of them |
| Keep a route HTTP only (a login, the bytes of a file) | leave it unmarked |
| Serve the channels on a namespace | `bridge.serve(socket)` in `handleConnection` of your gateway |
| Check the access token on REST and on the socket | `SocketIOBearerGuard` as `APP_GUARD`, or `@UseGuards(SocketIOBearerGuard)` on some controllers |
| Keep a route open without a token (the login, a health check) | `@SocketIOBearerPublic()` on its method or its controller |
| Refresh the access token from a cookie | `SocketIOBearerController` in your module: `POST /auth/refresh`, `POST /auth/logout` |
| Set the refresh cookie at the login | `refreshCookie(refreshToken, expiresAt)` in your login route |
| Refuse a socket without a valid token | `bridge.admit(socket)` in the middleware of your gateway |
| Answer a failure in your own format | the `errorOf` option |

## Conventions

- **One method, two entry points.** The controller method is the only implementation; the socket reaches it through
  Nest, with the guards, the global pipes and the global interceptors of REST.
- **The channel is the REST route.** `<verb>:<path>`, the verb in lowercase, the path template without the prefix:
  `get:/items/:id`.
- **The answer is an HTTP response.** `{ statusCode, headers, body }`, in the ack.
- **The refresh token never leaves its cookie.** Neither a body nor the socket carry it; the access token travels in
  `Authorization`, in the handshake and, right after a refresh, in `__bearerToken`.
