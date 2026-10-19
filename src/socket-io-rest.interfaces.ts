import type { Socket } from 'socket.io';

/** The injection token of the options (`SocketIORestModule.forRoot`). */
export const SOCKET_IO_REST_OPTIONS = 'blackcube:socket-io-rest-options';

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
    /** The headers of the request made of a message — what the socket presents of its account (`authorization`), read by
     * the guards as on REST. None when absent. */
    headersOf?: (socket: Socket) => Record<string, string | undefined>;
    /** The answer of a message that failed. When absent: the status and the response of an `HttpException`, 500
     * otherwise. */
    errorOf?: (error: unknown, channel: string) => ISocketIORestResponse;
}
