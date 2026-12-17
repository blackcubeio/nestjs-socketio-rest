import { type DynamicModule, Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { RestSocketBridge } from './rest-socket.bridge';
import { SocketIOBearerService } from './socket-io-bearer.service';
import { type ISocketIORestOptions, SOCKET_IO_REST_OPTIONS } from './socket-io-rest.interfaces';

/**
 * The bridge for the application: `SocketIORestModule.forRoot(options)` imported once, `RestSocketBridge` injected in the
 * gateway, `admit(socket)` in its middleware and `serve(socket)` at its connection — the gateway keeps its namespace,
 * the bridge brings the channels and the token of the socket. GLOBAL: the bearer (`SocketIOBearerGuard`,
 * `SocketIOBearerController`) is used from the modules of the controllers.
 */
@Module({})
export class SocketIORestModule {
    static forRoot(options: ISocketIORestOptions = {}): DynamicModule {
        return {
            global: true,
            module: SocketIORestModule,
            imports: [DiscoveryModule],
            providers: [
                { provide: SOCKET_IO_REST_OPTIONS, useValue: options },
                SocketIOBearerService,
                RestSocketBridge,
            ],
            exports: [
                SocketIOBearerService,
                RestSocketBridge,
            ],
        };
    }
}
