import { type CanActivate, type ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { SOCKET_IO_BEARER_PUBLIC_KEY } from './socket-io-bearer-public.decorator';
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
 * as a request does. A route marked `@SocketIOBearerPublic()` — on its method or on its controller — passes unchecked:
 * the refresh, the logout, the login of the application.
 */
@Injectable()
export class SocketIOBearerGuard implements CanActivate {
    constructor(
        private readonly bearerService: SocketIOBearerService,
        private readonly reflector: Reflector,
    ) {
    }

    async canActivate(context: ExecutionContext): Promise<boolean> {
        const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(SOCKET_IO_BEARER_PUBLIC_KEY, [context.getHandler(), context.getClass()]) === true;

        if (isPublic === false) {
            const request = context.switchToHttp().getRequest<IBearerRequest>();
            const header = request.headers.authorization;
            const user = typeof header === 'string' && header.startsWith('Bearer ') === true
                ? await this.bearerService.verify(header.slice('Bearer '.length))
                : null;

            if (user === null) {
                throw new UnauthorizedException();
            }

            request.user = user;
        }

        return true;
    }
}
