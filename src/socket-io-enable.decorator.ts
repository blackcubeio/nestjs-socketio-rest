import { SetMetadata } from '@nestjs/common';

/** The metadata `SocketIOEnable` sets — read by `RestSocketBridge`. */
export const SOCKET_IO_ENABLE_KEY = 'blackcube:socket-io-enable';

/**
 * A REST controller, or one of its routes, that Socket.IO serves too (`RestSocketBridge`): on the controller, every
 * route of it; on a method, that route only. Its channel is `verb:/path` (`get:/items/:id`), answered by the same
 * method. Explicit — a route nobody marked stays HTTP only: an authentication, the bytes of a file.
 */
export const SocketIOEnable = () => SetMetadata(SOCKET_IO_ENABLE_KEY, true);
