# Changelog

All notable changes to this project will be documented in this file.

## [Unreleased]

## [1.0.1] - 2026-12-31

- README: it opens on what the bridge is for, and states the two modes of a route — the REST request and its
  Socket.IO channel, the path template (`get:/items/:id`) with the path parameters and the query in the message — and
  what a call of `@blackcube/aurelia-api` becomes on each transport.
- `package.json` declares its keywords: `nestjs`, `socket.io`, `websocket`, `rest`, `bridge`.


## [1.0.0] - 2026-12-17

Initial release, published as `@blackcube/nestjs-socketio-rest`.

- The REST routes marked `@SocketIOEnable()` served on their Socket.IO channel `verb:/path` by the same controller
  methods, through Nest — the guards, the pipes and the interceptors run as on REST, in the order of REST; the answer
  in the ack as `{ statusCode, headers, body }`.
- The bearer, the same way on REST and on the socket: the application implements `ISocketIOBearer` (`verify`,
  `refresh`, synchronous or returning a Promise, awaited) on one provider marked `@SocketIOBearer()`;
  `SocketIOBearerGuard`, `SocketIOBearerController` (`POST /auth/refresh`, `POST /auth/logout`), `refreshCookie` and
  `@SocketIOBearerPublic()` on REST; `RestSocketBridge.admit` on the socket — the token of the handshake checked,
  presented on each message, a refreshed one (`__bearerToken`) adopted before the message is served.
- The rest of a message is the query of a `GET`, the body of every other verb (`DELETE` included), as in REST.
- Documentation: `docs/` for developers, `llm-doc/` for LLMs, shipped in the package.
- Peer dependencies: `@nestjs/common` and `@nestjs/core` `^12.1.3`, `socket.io` `^4.8.4`.
