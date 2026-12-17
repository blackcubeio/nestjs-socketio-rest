import { SetMetadata } from '@nestjs/common';

/** The metadata `SocketIOBearerPublic` sets — read by `SocketIOBearerGuard`. */
export const SOCKET_IO_BEARER_PUBLIC_KEY = 'blackcube:socket-io-bearer-public';

/**
 * A route — or every route of a controller — that `SocketIOBearerGuard` lets through without a token: the login of the
 * application, a health check. On REST and on the socket alike.
 */
export const SocketIOBearerPublic = () => SetMetadata(SOCKET_IO_BEARER_PUBLIC_KEY, true);
