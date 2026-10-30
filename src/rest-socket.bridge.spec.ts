import 'reflect-metadata';
import {
    Body,
    type CanActivate,
    Controller,
    createParamDecorator,
    Delete,
    type ExecutionContext,
    Get,
    HttpCode,
    HttpStatus,
    type INestApplication,
    Injectable,
    Module,
    NotFoundException,
    Param,
    Post,
    Query,
    Req,
    Res,
    type Type,
    UnauthorizedException,
    UseGuards,
    ValidationPipe,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { Test } from '@nestjs/testing';
import { type OnGatewayConnection, WebSocketGateway } from '@nestjs/websockets';
import { IsString } from 'class-validator';
import type { AddressInfo } from 'node:net';
import type { Socket } from 'socket.io';
import { io, type Socket as ClientSocket } from 'socket.io-client';
import { RestSocketBridge } from './rest-socket.bridge';
import { SocketIOEnable } from './socket-io-enable.decorator';
import type { ISocketIORestOptions, ISocketIORestResponse } from './socket-io-rest.interfaces';
import { SOCKET_BEARER_FIELD } from './socket-io-rest.interfaces';
import { SocketIORestModule } from './socket-io-rest.module';

/**
 * THE BRIDGE IN A REAL APPLICATION — NestJS on Express, its global pipe and guard, a gateway that calls `serve`, a real
 * Socket.IO client: no mock.
 */

const TOKEN = 'secret';

/** The headers of a socket, as an application gives them: its handshake token as `Authorization`. */
const OPTIONS: ISocketIORestOptions = {
    prefix: '/api',
    headersOf: (socket: Socket) => {
        return { Authorization: `Bearer ${String(socket.handshake.auth.token)}` };
    },
};

class ItemCreation {
    @IsString()
    name!: string;
}

/** The guards a request went through, in their order — what the guards of a route prove. */
interface ITrailed {
    trail?: string[];
}

/** A global guard, as on REST: the token in `Authorization`, the account attached to the request. */
@Injectable()
class TokenGuard implements CanActivate {
    canActivate(context: ExecutionContext): boolean {
        const request = context.switchToHttp().getRequest<ITrailed & { headers: Record<string, string | undefined>; user?: unknown }>();

        if (request.headers.authorization !== `Bearer ${TOKEN}`) {
            throw new UnauthorizedException('Invalid token.');
        }

        request.user = { id: 'account-1' };
        request.trail = ['token'];

        return true;
    }
}

/** A guard of a controller (`@UseGuards`), resolved from its module: it reads what the global guard attached — it runs
 * after it, as on REST — and lets through. */
@Injectable()
class OwnerGuard implements CanActivate {
    canActivate(context: ExecutionContext): boolean {
        const request = context.switchToHttp().getRequest<ITrailed & { user?: { id: string } }>();

        request.trail = [...(request.trail ?? []), `owner:${request.user?.id ?? 'nobody'}`];

        return true;
    }
}

/** A guard of a method: it refuses by a `false` — the 403 of REST — every id but `admin`. */
@Injectable()
class AdminGuard implements CanActivate {
    canActivate(context: ExecutionContext): boolean {
        const request = context.switchToHttp().getRequest<ITrailed & { params: Record<string, string> }>();

        request.trail = [...(request.trail ?? []), 'admin'];

        return request.params.id === 'admin';
    }
}

/** A parameter read on the path of the request — as a route serving several collections does. */
const PathOf = createParamDecorator((_data: unknown, context: ExecutionContext): string => {
    return context.switchToHttp().getRequest<{ path: string }>().path;
});

/** Marked on the controller: every route of it. */
@SocketIOEnable()
@Controller('items')
class ItemsController {
    @Get()
    list(@Query() query: Record<string, unknown>, @Res({ passthrough: true }) response: { setHeader(name: string, value: string): unknown }): unknown {
        response.setHeader('X-Total-Count', '2');

        return { query };
    }

    @Get(':id')
    get(@Param('id') id: string, @PathOf() path: string, @Req() request: { user?: unknown }): unknown {
        if (id !== 'a') {
            throw new NotFoundException('Unknown item.');
        }

        return { id, path, user: request.user };
    }

    @Post()
    create(@Body() creation: ItemCreation): unknown {
        return creation;
    }

    @Delete(':id')
    @HttpCode(HttpStatus.NO_CONTENT)
    delete(): void {
        return undefined;
    }
}

/** Marked on one method: that route only — declared on two paths. */
@Controller()
class KindsController {
    @SocketIOEnable()
    @Get(['cats', 'dogs'])
    list(@PathOf() path: string): unknown {
        return { path };
    }

    @Get('hidden')
    hidden(): unknown {
        return { hidden: true };
    }
}

/** Guarded on the controller and on one method (`@UseGuards`): the guards of REST, in its order. */
@SocketIOEnable()
@UseGuards(OwnerGuard)
@Controller('owned')
class OwnedController {
    @Get()
    list(@Req() request: ITrailed): unknown {
        return { trail: request.trail };
    }

    @Get(':id')
    @UseGuards(AdminGuard)
    get(@Param('id') id: string, @Req() request: ITrailed): unknown {
        return { id, trail: request.trail };
    }
}

/** The gateway of the application: its namespace, the bridge's channels at the connection. */
@WebSocketGateway({ namespace: '/test', transports: ['websocket'] })
class TestGateway implements OnGatewayConnection {
    constructor(
        private readonly bridge: RestSocketBridge,
    ) {
    }

    handleConnection(socket: Socket): void {
        this.bridge.serve(socket);
    }
}

/** An application of these controllers, with these options. */
function moduleOf(options: ISocketIORestOptions, controllers: Type[]): Type {
    @Module({
        imports: [SocketIORestModule.forRoot(options)],
        controllers,
        providers: [TestGateway, { provide: APP_GUARD, useClass: TokenGuard }],
    })
    class TestModule {
    }

    return TestModule;
}

/** The application started on a free port, its global pipe set as `main.ts` would; the URL of its namespace. */
async function start(options: ISocketIORestOptions, controllers: Type[]): Promise<{ app: INestApplication; url: string }> {
    const moduleRef = await Test.createTestingModule({ imports: [moduleOf(options, controllers)] }).compile();
    const app = moduleRef.createNestApplication({ logger: false });

    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }));
    app.useWebSocketAdapter(new IoAdapter(app));
    await app.listen(0);

    return { app, url: `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}/test` };
}

function connect(url: string, token: string): Promise<ClientSocket> {
    return new Promise((resolve, reject) => {
        const socket = io(url, { transports: ['websocket'], auth: { token }, reconnection: false });

        socket.on('connect', () => {
            resolve(socket);
        });
        socket.on('connect_error', reject);
    });
}

function ask(socket: ClientSocket, channel: string, message: object = {}): Promise<ISocketIORestResponse> {
    return socket.timeout(1000).emitWithAck(channel, message);
}

describe('RestSocketBridge', () => {
    let app: INestApplication;
    let socket: ClientSocket;
    let url: string;

    beforeAll(async () => {
        ({ app, url } = await start(OPTIONS, [ItemsController, KindsController, OwnedController]));
        socket = await connect(url, TOKEN);
    });

    afterAll(async () => {
        socket.close();
        await app.close();
    });

    it('serves the marked routes — every route of a marked controller, a marked method only, each path of a route', () => {
        expect([...app.get(RestSocketBridge).channels].sort()).toEqual([
            'delete:/items/:id',
            'get:/cats',
            'get:/dogs',
            'get:/items',
            'get:/items/:id',
            'get:/owned',
            'get:/owned/:id',
            'post:/items',
        ]);
    });

    it('answers as REST: the status, the headers the route writes, its body; the rest of a GET message is its query', async () => {
        expect(await ask(socket, 'get:/items', { page: '2' })).toEqual({ statusCode: 200, headers: { 'X-Total-Count': '2' }, body: { query: { page: '2' } } });
    });

    it('takes the path parameters out of the message, gives the request its prefixed path, runs the global guard', async () => {
        const response = await ask(socket, 'get:/items/:id', { id: 'a' });

        expect(response.statusCode).toBe(200);
        expect(response.body).toEqual({ id: 'a', path: '/api/items/a', user: { id: 'account-1' } });
    });

    it('answers a route declared on two paths on each of them, with its own path', async () => {
        expect((await ask(socket, 'get:/cats')).body).toEqual({ path: '/api/cats' });
        expect((await ask(socket, 'get:/dogs')).body).toEqual({ path: '/api/dogs' });
    });

    it('answers an HttpException with its status and its response', async () => {
        const response = await ask(socket, 'get:/items/:id', { id: 'b' });

        expect(response.statusCode).toBe(404);
        expect(response.body).toMatchObject({ statusCode: 404, message: 'Unknown item.' });
    });

    it('runs the global pipe on the body: 201 for a valid creation, 400 for an undeclared or a missing field', async () => {
        expect(await ask(socket, 'post:/items', { name: 'x' })).toEqual({ statusCode: 201, headers: {}, body: { name: 'x' } });
        expect((await ask(socket, 'post:/items', { name: 'x', bogus: 1 })).statusCode).toBe(400);
        expect((await ask(socket, 'post:/items', {})).statusCode).toBe(400);
    });

    it('answers the status the route declares (@HttpCode)', async () => {
        expect((await ask(socket, 'delete:/items/:id', { id: 'a' })).statusCode).toBe(204);
    });

    it('takes the reserved bearer field out of the message — it reaches neither the body (the strict pipe would refuse it) nor the query', async () => {
        // POST: the body goes through whitelist: true, forbidNonWhitelisted: true — were the field still there, it is a 400.
        expect((await ask(socket, 'post:/items', { name: 'x', [SOCKET_BEARER_FIELD]: 'fresh' })).statusCode).toBe(201);
        // GET: the rest is the query — the reserved field must not surface there either.
        expect((await ask(socket, 'get:/items', { page: '2', [SOCKET_BEARER_FIELD]: 'fresh' })).body).toEqual({ query: { page: '2' } });
    });

    it('binds no listener for a route nobody marked: no ack', async () => {
        await expect(ask(socket, 'get:/hidden')).rejects.toThrow();
    });

    it('refuses as the guard refuses: a socket with another token gets the 401 of REST', async () => {
        const stranger = await connect(url, 'other');

        try {
            expect((await ask(stranger, 'get:/items')).statusCode).toBe(401);
        } finally {
            stranger.close();
        }
    });

    it('runs the guards of the controller and of the method (@UseGuards) after the global one, in the order of REST', async () => {
        expect((await ask(socket, 'get:/owned')).body).toEqual({ trail: ['token', 'owner:account-1'] });
        expect((await ask(socket, 'get:/owned/:id', { id: 'admin' })).body).toEqual({ id: 'admin', trail: ['token', 'owner:account-1', 'admin'] });
    });

    it('answers the 403 of REST when a guard of the route says no', async () => {
        const response = await ask(socket, 'get:/owned/:id', { id: 'x' });

        expect(response.statusCode).toBe(403);
        expect(response.body).toMatchObject({ statusCode: 403, message: 'Forbidden resource' });
    });

    it('answers a failure as the application says (errorOf)', async () => {
        const custom = await start({ ...OPTIONS, errorOf: (_error, channel) => {
            return { statusCode: 418, headers: {}, body: { channel } };
        } }, [ItemsController]);
        const client = await connect(custom.url, TOKEN);

        try {
            expect(await ask(client, 'get:/items/:id', { id: 'b' })).toEqual({ statusCode: 418, headers: {}, body: { channel: 'get:/items/:id' } });
        } finally {
            client.close();
            await custom.app.close();
        }
    });

    it('does not start when two routes answer the same channel', async () => {
        @SocketIOEnable()
        @Controller('same')
        class FirstController {
            @Get()
            list(): unknown {
                return [];
            }
        }

        @SocketIOEnable()
        @Controller()
        class SecondController {
            @Get('same')
            list(): unknown {
                return [];
            }
        }

        const moduleRef = await Test.createTestingModule({ imports: [moduleOf(OPTIONS, [FirstController, SecondController])] }).compile();
        const duplicated = moduleRef.createNestApplication({ logger: false });

        await expect(duplicated.init()).rejects.toThrow('RestSocketBridge: channels declared twice: get:/same');
    });
});
