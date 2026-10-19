import { type DynamicModule, Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { RestSocketBridge } from './rest-socket.bridge';
import { type ISocketIORestOptions, SOCKET_IO_REST_OPTIONS } from './socket-io-rest.interfaces';

/**
 * The bridge for the module of the gateway: `SocketIORestModule.forRoot(options)` imported there, `RestSocketBridge`
 * injected in the gateway, `serve(socket)` called at its connection — the gateway keeps its namespace and its
 * handshake, the bridge brings the channels.
 */
@Module({})
export class SocketIORestModule {
    static forRoot(options: ISocketIORestOptions = {}): DynamicModule {
        return {
            module: SocketIORestModule,
            imports: [DiscoveryModule],
            providers: [
                { provide: SOCKET_IO_REST_OPTIONS, useValue: options },
                RestSocketBridge,
            ],
            exports: [RestSocketBridge],
        };
    }
}
