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
    UseGuards,
    ValidationPipe,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { Test } from '@nestjs/testing';
import { type OnGatewayConnection, type OnGatewayInit, WebSocketGateway } from '@nestjs/websockets';
import { IsString } from 'class-validator';
import type { AddressInfo } from 'node:net';
import type { Namespace, Socket } from 'socket.io';
import { io, type Socket as ClientSocket } from 'socket.io-client';
import { refreshCookie } from './refresh-cookie';
import { RestSocketBridge } from './rest-socket.bridge';
import { SocketIOBearerController } from './socket-io-bearer.controller';
import { SocketIOBearer } from './socket-io-bearer.decorator';
import { SocketIOBearerGuard } from './socket-io-bearer.guard';
import { SocketIOEnable } from './socket-io-enable.decorator';
import type { ISocketIOBearer, ISocketIORestOptions, ISocketIORestResponse } from './socket-io-rest.interfaces';
import { SOCKET_BEARER_FIELD } from './socket-io-rest.interfaces';
import { SocketIORestModule } from './socket-io-rest.module';

/**
 * THE BRIDGE IN A REAL APPLICATION — NestJS on Express, its global pipe and the bearer guard, a gateway that admits by
 * the bearer and calls `serve`, a real Socket.IO client and `fetch`: no mock.
 */

/** The access token of `account-1`. */
const TOKEN = 'secret';

/** The access token of `account-2` — the one the refresh makes. */
const FRESH = 'fresh-secret';

/** The refresh token the cookie carries. */
const REFRESH = 'refresh-secret';

const OPTIONS: ISocketIORestOptions = {
    prefix: '/api',
};

/** The access tokens of the test application: two valid ones, one refresh — and the empty token, accepted to prove the
 * package never presents it. */
@SocketIOBearer()
@Injectable()
class Tokens implements ISocketIOBearer<{ id: string }> {
    verify(accessToken: string): { id: string } | null {
        let user: { id: string } | null = null;

        if (accessToken === TOKEN) {
            user = { id: 'account-1' };
        } else if (accessToken === FRESH) {
            user = { id: 'account-2' };
        } else if (accessToken === '') {
            user = { id: 'empty' };
        }

        return user;
    }

    refresh(refreshToken: string): string | null {
        return refreshToken === REFRESH ? FRESH : null;
    }
}

class ItemCreation {
    @IsString()
    name!: string;
}

/** The guards a request went through, in their order — what the guards of a route prove. */
interface ITrailed {
    trail?: string[];
}

/** A guard of a controller (`@UseGuards`), resolved from its module: it reads the account the bearer guard attached —
 * it runs after it, as on REST — and lets through. */
@Injectable()
class OwnerGuard implements CanActivate {
    canActivate(context: ExecutionContext): boolean {
        const request = context.switchToHttp().getRequest<ITrailed & { user?: { id: string } }>();

        request.trail = [`owner:${request.user?.id ?? 'nobody'}`];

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

/** The gateway of the application: its namespace, the handshake by the bearer, the bridge's channels at the
 * connection. */
@WebSocketGateway({ namespace: '/test', transports: ['websocket'] })
class TestGateway implements OnGatewayInit, OnGatewayConnection {
    constructor(
        private readonly bridge: RestSocketBridge,
    ) {
    }

    afterInit(namespace: Namespace): void {
        namespace.use((socket: Socket, next: (error?: Error) => void) => {
            if (this.bridge.admit(socket) === true) {
                next();
            } else {
                next(new Error('Unauthorized'));
            }
        });
    }

    handleConnection(socket: Socket): void {
        this.bridge.serve(socket);
    }
}

/** An application of these controllers — with its bearer or without —, with these options, the bearer guard global. */
function moduleOf(options: ISocketIORestOptions, controllers: Type[], withBearer = true): Type {
    @Module({
        imports: [SocketIORestModule.forRoot(options)],
        controllers: [...controllers, SocketIOBearerController],
        providers: [
            TestGateway,
            { provide: APP_GUARD, useClass: SocketIOBearerGuard },
            ...(withBearer === true ? [Tokens] : []),
        ],
    })
    class TestModule {
    }

    return TestModule;
}

/** The application started on a free port, its global prefix and pipe set as `main.ts` would; its HTTP base and the
 * URL of its namespace. */
async function start(options: ISocketIORestOptions, controllers: Type[], withBearer = true): Promise<{ app: INestApplication; base: string; url: string }> {
    const moduleRef = await Test.createTestingModule({ imports: [moduleOf(options, controllers, withBearer)] }).compile();
    const app = moduleRef.createNestApplication({ logger: false });

    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }));
    app.useWebSocketAdapter(new IoAdapter(app));
    await app.listen(0);

    const base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;

    return { app, base, url: `${base}/test` };
}

/** A client on the namespace with this handshake `auth` — rejected by a `connect_error`. */
function connectWith(url: string, auth: Record<string, unknown>): Promise<ClientSocket> {
    return new Promise((resolve, reject) => {
        const socket = io(url, { transports: ['websocket'], auth, reconnection: false });

        socket.on('connect', () => {
            resolve(socket);
        });
        socket.on('connect_error', (error: Error) => {
            socket.close();
            reject(error);
        });
    });
}

function connect(url: string, token: string): Promise<ClientSocket> {
    return connectWith(url, { token });
}

/** Whether the namespace admits a client with this handshake `auth`. */
async function admits(url: string, auth: Record<string, unknown>): Promise<boolean> {
    let admitted = false;

    try {
        const socket = await connectWith(url, auth);

        socket.close();
        admitted = true;
    } catch {
        admitted = false;
    }

    return admitted;
}

function ask(socket: ClientSocket, channel: string, message: object = {}): Promise<ISocketIORestResponse> {
    return socket.timeout(1000).emitWithAck(channel, message);
}

/** The user of an item read on the socket. */
async function userOnSocket(socket: ClientSocket, message: object): Promise<unknown> {
    const response = await ask(socket, 'get:/items/:id', message);

    return (response.body as { user?: { id: string } }).user?.id;
}

/** A REST request: its status, its `Set-Cookie`, its body. */
async function rest(url: string, init: RequestInit = {}): Promise<{ status: number; cookie: string | null; body: unknown }> {
    const response = await fetch(url, init);

    return { status: response.status, cookie: response.headers.get('set-cookie'), body: await response.json() };
}

describe('RestSocketBridge', () => {
    let app: INestApplication;
    let socket: ClientSocket;
    let base: string;
    let url: string;

    beforeAll(async () => {
        ({ app, base, url } = await start(OPTIONS, [ItemsController, KindsController, OwnedController]));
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

    it('takes the path parameters out of the message, gives the request its prefixed path, runs the bearer guard', async () => {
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
        const client = await connect(url, TOKEN);

        try {
            // POST: the body goes through whitelist: true, forbidNonWhitelisted: true — were the field still there, it is a 400.
            expect((await ask(client, 'post:/items', { name: 'x', [SOCKET_BEARER_FIELD]: FRESH })).statusCode).toBe(201);
            // GET: the rest is the query — the reserved field must not surface there either.
            expect((await ask(client, 'get:/items', { page: '2', [SOCKET_BEARER_FIELD]: FRESH })).body).toEqual({ query: { page: '2' } });
        } finally {
            client.close();
        }
    });

    it('binds no listener for a route nobody marked, nor for the routes of the refresh: no ack', async () => {
        await expect(ask(socket, 'get:/hidden')).rejects.toThrow();
        await expect(ask(socket, 'post:/auth/refresh')).rejects.toThrow();
    });

    it('runs the guards of the controller and of the method (@UseGuards) after the bearer guard, in the order of REST', async () => {
        expect((await ask(socket, 'get:/owned')).body).toEqual({ trail: ['owner:account-1'] });
        expect((await ask(socket, 'get:/owned/:id', { id: 'admin' })).body).toEqual({ id: 'admin', trail: ['owner:account-1', 'admin'] });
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

    it('admits a socket whose handshake token the bearer verifies, and no other', async () => {
        expect(await admits(url, { token: TOKEN })).toBe(true);
        expect(await admits(url, { token: 'forged' })).toBe(false);
        expect(await admits(url, { token: '' })).toBe(false);
        expect(await admits(url, {})).toBe(false);
    });

    it('admits no socket when no provider is marked @SocketIOBearer()', async () => {
        const unguarded = await start(OPTIONS, [ItemsController], false);

        try {
            expect(await admits(unguarded.url, { token: TOKEN })).toBe(false);
        } finally {
            await unguarded.app.close();
        }
    });

    it('presents the token of the socket over an authorization of headersOf', async () => {
        const forging = await start({ ...OPTIONS, headersOf: () => {
            return { Authorization: 'Bearer forged' };
        } }, [ItemsController]);
        const client = await connect(forging.url, TOKEN);

        try {
            expect(await userOnSocket(client, { id: 'a' })).toBe('account-1');
        } finally {
            client.close();
            await forging.app.close();
        }
    });

    it('adopts a refreshed token before the message is served, and keeps it for the next ones', async () => {
        const client = await connect(url, TOKEN);

        try {
            expect(await userOnSocket(client, { id: 'a', [SOCKET_BEARER_FIELD]: FRESH })).toBe('account-2');
            expect(await userOnSocket(client, { id: 'a' })).toBe('account-2');
        } finally {
            client.close();
        }
    });

    it('keeps the current token when the refreshed one is not valid', async () => {
        const client = await connect(url, TOKEN);

        try {
            expect((await ask(client, 'get:/items/:id', { id: 'a', [SOCKET_BEARER_FIELD]: 'forged' })).statusCode).toBe(200);
            expect(await userOnSocket(client, { id: 'a' })).toBe('account-1');
        } finally {
            client.close();
        }
    });

    it('guards REST with the 401 of Nest, and gives the route the identity of a valid bearer', async () => {
        for (const authorization of [undefined, 'Bearer forged', `Basic ${TOKEN}`]) {
            const answer = await rest(`${base}/api/items/a`, authorization === undefined ? {} : { headers: { Authorization: authorization } });

            expect(answer.status).toBe(401);
            expect(answer.body).toEqual({ message: 'Unauthorized', statusCode: 401 });
        }

        const answer = await rest(`${base}/api/items/a`, { headers: { Authorization: `Bearer ${TOKEN}` } });

        expect(answer.status).toBe(200);
        expect((answer.body as { user: unknown }).user).toEqual({ id: 'account-1' });
    });

    it('refreshes from the cookie, and says why not otherwise', async () => {
        const refresh = (headers: Record<string, string> = {}) => {
            return rest(`${base}/api/auth/refresh`, { method: 'POST', headers });
        };

        expect((await refresh()).body).toEqual({ message: 'no_refresh', error: 'Unauthorized', statusCode: 401 });
        expect((await refresh({ Cookie: 'refreshToken=forged' })).body).toEqual({ message: 'invalid_refresh', error: 'Unauthorized', statusCode: 401 });
        // The first refreshToken only: empty, there is none — a second one is not looked for.
        expect((await refresh({ Cookie: `refreshToken=; refreshToken=${REFRESH}` })).body).toEqual({ message: 'no_refresh', error: 'Unauthorized', statusCode: 401 });

        const refreshed = await refresh({ Cookie: `theme=dark; refreshToken=${REFRESH}` });

        expect(refreshed.status).toBe(200);
        expect(refreshed.body).toEqual({ token: FRESH });

        const item = await rest(`${base}/api/items/a`, { headers: { Authorization: `Bearer ${FRESH}` } });

        expect((item.body as { user: unknown }).user).toEqual({ id: 'account-2' });
    });

    it('logs out by clearing the cookie with the attributes it was set with', async () => {
        const answer = await rest(`${base}/api/auth/logout`, { method: 'POST' });

        expect(answer.status).toBe(200);
        expect(answer.body).toEqual({ ok: true });
        expect(answer.cookie?.startsWith('refreshToken=;')).toBe(true);

        for (const attribute of ['Max-Age=0', 'HttpOnly', 'Secure', 'SameSite=None', 'Path=/']) {
            expect(answer.cookie).toContain(attribute);
        }
    });

    it('sets the refresh cookie httpOnly, cross-site, and expiring with the token', () => {
        const cookie = refreshCookie(REFRESH, new Date(1_800_000_000_000));

        expect(cookie.startsWith(`refreshToken=${REFRESH};`)).toBe(true);

        for (const attribute of ['HttpOnly', 'Secure', 'SameSite=None', 'Path=/', 'Expires=Fri, 15 Jan 2027 08:00:00 GMT']) {
            expect(cookie).toContain(attribute);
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

    it('does not start when two providers are marked @SocketIOBearer()', async () => {
        @SocketIOBearer()
        @Injectable()
        class OtherTokens extends Tokens {
        }

        @Module({
            imports: [SocketIORestModule.forRoot(OPTIONS)],
            providers: [Tokens, OtherTokens],
        })
        class DoubleModule {
        }

        const moduleRef = await Test.createTestingModule({ imports: [DoubleModule] }).compile();
        const doubled = moduleRef.createNestApplication({ logger: false });

        await expect(doubled.init()).rejects.toThrow('SocketIOBearerService: 2 providers marked @SocketIOBearer(), one expected');
    });
});
