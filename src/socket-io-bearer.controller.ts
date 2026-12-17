import { Controller, Headers, HttpCode, HttpStatus, Post, Res, UnauthorizedException } from '@nestjs/common';
import { clearedRefreshCookie, refreshTokenOf } from './refresh-cookie';
import { SocketIOBearerPublic } from './socket-io-bearer-public.decorator';
import { SocketIOBearerService } from './socket-io-bearer.service';

/**
 * THE ROUTES OF THE REFRESH, REST ONLY and public (`@SocketIOBearerPublic()`) — even behind a global
 * `SocketIOBearerGuard`. The application lists this controller in its module, under its prefix:
 *   - `POST /auth/refresh` reads the cookie `refreshToken` and answers `{ token }`, the new access token the application
 *     made of it; without the cookie, 401 `no_refresh`; refused, 401 `invalid_refresh`;
 *   - `POST /auth/logout` clears the cookie and answers `{ ok: true }`.
 *
 * The login stays the application's (its credentials are its own): it sets the cookie with `refreshCookie`.
 */
@SocketIOBearerPublic()
@Controller('auth')
export class SocketIOBearerController {
    constructor(
        private readonly bearerService: SocketIOBearerService,
    ) {
    }

    @Post('refresh')
    @HttpCode(HttpStatus.OK)
    async refresh(@Headers('cookie') cookie: string | undefined): Promise<{ token: string }> {
        const refreshToken = refreshTokenOf(cookie);

        if (refreshToken === null) {
            throw new UnauthorizedException('no_refresh');
        }

        const token = await this.bearerService.refresh(refreshToken);

        if (token === null) {
            throw new UnauthorizedException('invalid_refresh');
        }

        return { token };
    }

    @Post('logout')
    @HttpCode(HttpStatus.OK)
    logout(@Res({ passthrough: true }) response: { setHeader(name: string, value: string): unknown }): { ok: true } {
        response.setHeader('Set-Cookie', clearedRefreshCookie());

        return { ok: true };
    }
}
