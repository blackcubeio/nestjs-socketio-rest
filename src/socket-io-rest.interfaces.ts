import type { Socket } from 'socket.io';

/** The injection token of the options (`SocketIORestModule.forRoot`). */
export const SOCKET_IO_REST_OPTIONS = 'blackcube:socket-io-rest-options';

/** The reserved field a socket message may carry a freshly refreshed access token in, so a long-lived socket does not
 * keep presenting an expired one. Optional: a message without it is served exactly as before. The front puts it there
 * only right after a refresh; the bridge takes it out of the message (it reaches neither query nor body) and, when the
 * application has a provider marked `@SocketIOBearer()`, adopts it when valid — the socket presents it from this
 * message on. */
export const SOCKET_BEARER_FIELD = '__bearerToken';

/** The httpOnly cookie the refresh token lives in — it never leaves it: neither the body nor the socket carry it. */
export const REFRESH_COOKIE = 'refreshToken';

/**
 * THE ACCESS TOKENS OF THE APPLICATION — what it delegates to the package, on a provider marked `@SocketIOBearer()`
 * (one per application). Present, it turns the bearer on:
 *   - on REST, `SocketIOBearerGuard` checks the `Authorization: Bearer` of a request and puts its identity on it
 *     (`request.user`), and `SocketIOBearerController` serves `POST /auth/refresh` and `POST /auth/logout`;
 *   - on the socket, the token of the handshake is checked and kept (`RestSocketBridge.admit`), presented as
 *     `Authorization: Bearer` on each message, and a refreshed one (`SOCKET_BEARER_FIELD`) adopted when valid.
 */
export interface ISocketIOBearer<TUser = unknown> {
    /** An access token checked (its signature, its expiry, its account): its identity, `null` when it is not valid —
     * synchronous or not, the package awaits it. */
    verify(accessToken: string): TUser | null | Promise<TUser | null>;
    /** A new access token made from the refresh token of the cookie, `null` when it is refused — synchronous or not. */
    refresh(refreshToken: string): string | null | Promise<string | null>;
}

/**
 * The answer of a channel, in the ack — the form of an HTTP response: its status, its headers (the pagination, the
 * `Location`), its body.
 */
export interface ISocketIORestResponse<T = unknown> {
    statusCode: number;
    headers: Record<string, string>;
    body: T;
}

/** What the application tells the bridge — everything else is read on its REST routes. */
export interface ISocketIORestOptions {
    /** The modules whose controllers are read — every controller of the application when absent. */
    include?: Function[];
    /** The prefix the REST routes are served under (`/api`, a `RouterModule` or a global prefix): the `path` of the
     * request made of a message carries it, as REST would — the channel does not (`get:/items/:id`). */
    prefix?: string;
    /** The headers of the request made of a message, read by the guards as on REST — besides the `authorization` of the
     * bearer, which wins over one given here. None when absent. */
    headersOf?: (socket: Socket) => Record<string, string | undefined>;
    /** The answer of a message that failed. When absent: the status and the response of an `HttpException`, 500
     * otherwise. */
    errorOf?: (error: unknown, channel: string) => ISocketIORestResponse;
}
