import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { DiscoveryService, Reflector } from '@nestjs/core';
import { SOCKET_IO_BEARER_KEY } from './socket-io-bearer.decorator';
import type { ISocketIOBearer } from './socket-io-rest.interfaces';

/**
 * THE BEARER OF THE APPLICATION, as the package holds it: the provider marked `@SocketIOBearer()`, found once the
 * application is assembled. Without one, nothing verifies: every token is refused. Its answers are awaited: an
 * application may read its accounts in a database.
 */
@Injectable()
export class SocketIOBearerService implements OnApplicationBootstrap {
    private readonly logger = new Logger(SocketIOBearerService.name);
    private bearer: ISocketIOBearer | null = null;

    constructor(
        private readonly discoveryService: DiscoveryService,
        private readonly reflector: Reflector,
    ) {
    }

    /** A provider is marked `@SocketIOBearer()`. */
    get enabled(): boolean {
        return this.bearer !== null;
    }

    /** The provider marked `@SocketIOBearer()`, read once the application is assembled. Two: the application does not
     * start. */
    onApplicationBootstrap(): void {
        const bearers = new Set<ISocketIOBearer>();

        for (const wrapper of this.discoveryService.getProviders()) {
            if (typeof wrapper.metatype === 'function'
                && wrapper.instance !== undefined
                && wrapper.instance !== null
                && this.reflector.get<boolean | undefined>(SOCKET_IO_BEARER_KEY, wrapper.metatype) === true) {
                bearers.add(wrapper.instance as ISocketIOBearer);
            }
        }

        if (bearers.size > 1) {
            throw new Error(`SocketIOBearerService: ${bearers.size} providers marked @SocketIOBearer(), one expected`);
        }

        this.bearer = [...bearers][0] ?? null;
        this.logger.log(this.bearer === null ? 'no bearer: every token refused' : 'bearer on');
    }

    /** An access token checked by the application: its identity, `null` when it is not valid — or when it throws. */
    async verify(accessToken: string): Promise<unknown> {
        let user: unknown = null;

        if (this.bearer !== null && accessToken !== '') {
            try {
                user = (await this.bearer.verify(accessToken)) ?? null;
            } catch {
                user = null;
            }
        }

        return user;
    }

    /** A new access token made by the application from a refresh token, `null` when refused — or when it throws. */
    async refresh(refreshToken: string): Promise<string | null> {
        let token: string | null = null;

        if (this.bearer !== null && refreshToken !== '') {
            try {
                token = (await this.bearer.refresh(refreshToken)) ?? null;
            } catch {
                token = null;
            }
        }

        return token;
    }
}
