import { SetMetadata } from '@nestjs/common';

/** The metadata `SocketIOBearer` sets — read by `SocketIOBearerService`. */
export const SOCKET_IO_BEARER_KEY = 'blackcube:socket-io-bearer';

/**
 * The provider of the application that holds its access tokens (`ISocketIOBearer`: `verify`, `refresh`). One per
 * application — two, the application does not start. Marked, it turns the bearer on, on REST and on the socket.
 */
export const SocketIOBearer = () => SetMetadata(SOCKET_IO_BEARER_KEY, true);
