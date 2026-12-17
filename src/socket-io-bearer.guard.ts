import { type CanActivate, type ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { SocketIOBearerController } from './socket-io-bearer.controller';
import { SocketIOBearerService } from './socket-io-bearer.service';

/** The request the guard reads and completes. */
interface IBearerRequest {
    headers: Record<string, string | string[] | undefined>;
    user?: unknown;
}

/**
 * THE GUARD OF THE BEARER — `@UseGuards(SocketIOBearerGuard)` on a controller, or `APP_GUARD`: the
 * `Authorization: Bearer` of the request checked by the application, its identity put on the request (`request.user`);
 * without a valid one, the 401 of Nest, `{ message: "Unauthorized", statusCode: 401 }`. A socket message goes through it
 * as a request does. The routes of `SocketIOBearerController` (the refresh, the logout) stay public.
 */
@Injectable()
export class SocketIOBearerGuard implements CanActivate {
    constructor(
        private readonly bearerService: SocketIOBearerService,
    ) {
    }

    canActivate(context: ExecutionContext): boolean {
        const isPublic = context.getClass() === SocketIOBearerController;

        if (isPublic === false) {
            const request = context.switchToHttp().getRequest<IBearerRequest>();
            const header = request.headers.authorization;
            const user = typeof header === 'string' && header.startsWith('Bearer ') === true
                ? this.bearerService.verify(header.slice('Bearer '.length))
                : null;

            if (user === null) {
                throw new UnauthorizedException();
            }

            request.user = user;
        }

        return true;
    }
}
