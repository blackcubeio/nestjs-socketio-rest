import { type CanActivate, ForbiddenException, HttpException, HttpStatus, Inject, Injectable, Logger, OnApplicationBootstrap, type ParamData, RequestMethod } from '@nestjs/common';
import { GUARDS_METADATA, HTTP_CODE_METADATA, METHOD_METADATA, PATH_METADATA, ROUTE_ARGS_METADATA } from '@nestjs/common/constants';
import { RouteParamtypes } from '@nestjs/common/internal';
import { ApplicationConfig, DiscoveryService, ExternalContextCreator, MetadataScanner, Reflector } from '@nestjs/core';
import { FORBIDDEN_MESSAGE } from '@nestjs/core/guards/constants';
import { GuardsConsumer } from '@nestjs/core/guards/guards-consumer';
import type { InstanceWrapper } from '@nestjs/core/injector/instance-wrapper';
import type { Socket } from 'socket.io';
import { SocketIOBearerService } from './socket-io-bearer.service';
import { SOCKET_IO_ENABLE_KEY } from './socket-io-enable.decorator';
import { type ISocketIORestOptions, type ISocketIORestResponse, SOCKET_BEARER_FIELD, SOCKET_IO_REST_OPTIONS } from './socket-io-rest.interfaces';

/** The verb of a channel: the HTTP method of its route, in lowercase. */
type Verb = 'get' | 'post' | 'put' | 'patch' | 'delete';

/** The verb of a channel, by the method of its REST route — the others (`ALL`, `HEAD`…) are not carried. */
const VERB_OF_METHOD: Partial<Record<RequestMethod, Verb>> = {
    [RequestMethod.GET]: 'get',
    [RequestMethod.POST]: 'post',
    [RequestMethod.PUT]: 'put',
    [RequestMethod.PATCH]: 'patch',
    [RequestMethod.DELETE]: 'delete',
};

/** The request a REST route reads, made of a socket message: its method and its path as REST receives them (the prefix
 * included), the headers of the socket, the path parameters, the rest as the query (GET, DELETE) or the body; `user`,
 * free for a guard to attach the account to. */
interface IRestSocketRequest {
    method: string;
    path: string;
    headers: Record<string, string | undefined>;
    params: Record<string, string>;
    query: Record<string, unknown>;
    body: Record<string, unknown>;
    user?: unknown;
}

/** The response a REST route writes its headers on (`@Res({ passthrough: true })`): the pagination, the `Location`. */
class RestSocketResponse {
    public readonly headers: Record<string, string> = {};

    public setHeader(name: string, value: string | number): this {
        this.headers[name] = String(value);

        return this;
    }
}

/** A REST route served on the socket: its channel, its path, its path parameters, its status, its guards — the global
 * ones, the controller's, the method's, in that order — with the controller and the method their context names, and
 * its call through Nest. */
interface IRestSocketRoute {
    channel: string;
    verb: Verb;
    path: string;
    names: string[];
    statusCode: number;
    guards: CanActivate[];
    instance: object;
    method: (...args: unknown[]) => unknown;
    handler: (request: IRestSocketRequest, response: RestSocketResponse) => Promise<unknown>;
}

/** What each argument of a REST route reads in the request made of the message — `MapInputToRest`. A route reading
 * anything else (a file) is never `@SocketIOEnable()`. */
const PARAMS_FACTORY = {
    exchangeKeyForValue(type: number, data: ParamData | undefined, [request, response]: [IRestSocketRequest, RestSocketResponse]): unknown {
        const key = typeof data === 'string' ? data : null;
        let value: unknown;

        if (type === RouteParamtypes.REQUEST) {
            value = request;
        } else if (type === RouteParamtypes.RESPONSE) {
            value = response;
        } else if (type === RouteParamtypes.BODY) {
            value = key === null ? request.body : request.body[key];
        } else if (type === RouteParamtypes.QUERY) {
            value = key === null ? request.query : request.query[key];
        } else if (type === RouteParamtypes.PARAM) {
            value = key === null ? request.params : request.params[key];
        } else if (type === RouteParamtypes.HEADERS) {
            value = key === null ? request.headers : request.headers[key.toLowerCase()];
        }

        return value;
    },
};

/** The answer of a message that failed, when the application gives none: the status and the response of an
 * `HttpException`, as Nest answers it on REST; 500 otherwise. */
function defaultErrorOf(error: unknown): ISocketIORestResponse {
    let answer: ISocketIORestResponse;

    if (error instanceof HttpException) {
        const response = error.getResponse();

        answer = {
            statusCode: error.getStatus(),
            headers: { 'content-type': 'application/json' },
            body: typeof response === 'string' ? { statusCode: error.getStatus(), message: response } : response,
        };
    } else {
        answer = {
            statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
            headers: { 'content-type': 'application/json' },
            body: { statusCode: HttpStatus.INTERNAL_SERVER_ERROR, message: 'Internal server error' },
        };
    }

    return answer;
}

/** The segments of a path as Nest declares it — a string or a list of them —, without their `/`. */
function segmentsOf(declared: string | string[] | undefined): string[] {
    return (Array.isArray(declared) === true ? declared as string[] : [(declared as string | undefined) ?? '']).map((segment) => {
        return segment.replace(/^\/+|\/+$/g, '');
    });
}

/**
 * THE REST ROUTES ON THE SOCKET — every route marked `@SocketIOEnable()` (its controller or itself) answers its channel
 * `verb:/path`: THE SAME METHOD of the REST controller, through Nest — its guards, the global ones and those of
 * `@UseGuards` on the controller and on the method, in the order of REST, reading the headers of the socket
 * (`headersOf`); its global pipes and interceptors (`ExternalContextCreator`) —, its answer in the ack as
 * `{ statusCode, headers, body }`, its failure as `errorOf` says. A route declared on several paths answers each of
 * their channels; two routes on the same channel, the application does not start.
 *
 * The guards are run by the bridge itself (`GuardsConsumer`, the consumer of REST): `ExternalContextCreator` resolves
 * the enhancers of a PROVIDER only — for a controller it finds no module (`getContextModuleKey` and `getHostModuleKey`
 * both look among the providers) and drops the guards of `@UseGuards` without a word. The bridge resolves them from the
 * module of the controller, where Nest instantiated them, after the global ones of `ApplicationConfig`. The pipes and
 * the interceptors, the controller's and the parameters' included, are resolved by `ExternalContextCreator` once it is
 * told that module (`contextCreatorOf`).
 *
 * The channels are bound on each socket by the gateway of the application (`serve`, at its connection), ONE listener
 * per channel (`socket.on`): they go through the middlewares of the socket (`socket.use`) — `onAny` would not.
 *
 * THE BEARER: with a provider marked `@SocketIOBearer()`, the gateway admits a socket by `admit` (the token of its
 * handshake, checked and kept), each message presents that token as `Authorization: Bearer`, and a refreshed one
 * (`SOCKET_BEARER_FIELD`) is adopted, when valid, before the message is served.
 */
@Injectable()
export class RestSocketBridge implements OnApplicationBootstrap {
    private readonly logger = new Logger(RestSocketBridge.name);
    private readonly guardsConsumer = new GuardsConsumer();
    /** The token each socket presents: the one of its handshake, then the last refreshed one it adopted. */
    private readonly tokens = new WeakMap<Socket, string>();
    private routes: IRestSocketRoute[] = [];

    constructor(
        private readonly discoveryService: DiscoveryService,
        private readonly metadataScanner: MetadataScanner,
        private readonly reflector: Reflector,
        private readonly externalContextCreator: ExternalContextCreator,
        private readonly applicationConfig: ApplicationConfig,
        private readonly bearerService: SocketIOBearerService,
        @Inject(SOCKET_IO_REST_OPTIONS) private readonly options: ISocketIORestOptions,
    ) {
    }

    /** The channels served, in the order of their controllers. */
    get channels(): string[] {
        return this.routes.map((route) => {
            return route.channel;
        });
    }

    /** The routes read once the application is assembled — its global pipes and guards set. Two routes on the same
     * channel: the application does not start. */
    onApplicationBootstrap(): void {
        const routes: IRestSocketRoute[] = [];

        for (const wrapper of this.discoveryService.getControllers(this.options.include === undefined ? {} : { include: this.options.include })) {
            const instance = wrapper.instance as Record<string, unknown> | undefined;

            if (instance !== undefined && wrapper.metatype !== null) {
                for (const methodName of this.metadataScanner.getAllMethodNames(Object.getPrototypeOf(instance))) {
                    if (this.isEnabled(wrapper.metatype, instance[methodName]) === true) {
                        routes.push(...this.routesOf(wrapper, instance, wrapper.metatype, methodName));
                    }
                }
            }
        }

        const channels = routes.map((route) => {
            return route.channel;
        });
        const twice = channels.filter((channel, index) => {
            return channels.indexOf(channel) !== index;
        });

        if (twice.length > 0) {
            throw new Error(`RestSocketBridge: channels declared twice: ${twice.join(', ')}`);
        }

        this.routes = routes;
        this.logger.log(`${routes.length} channels served: ${channels.join(', ')}`);
    }

    /**
     * THE HANDSHAKE OF A SOCKET, for the middleware of the gateway (`server.use`): the token of its `auth` (`{ token }`)
     * checked by the bearer and, when valid, kept with its identity (`socket.data.user`). `false` — the middleware
     * refuses the socket — when the token is absent or not valid, and when no provider is marked `@SocketIOBearer()`: a
     * token nobody can check admits nobody.
     */
    async admit(socket: Socket): Promise<boolean> {
        const auth = socket.handshake.auth as { token?: unknown } | undefined;
        const token = typeof auth?.token === 'string' ? auth.token : '';
        let admitted = false;

        if (this.bearerService.enabled === false) {
            this.logger.error(`${socket.id} : refused — admit without a provider marked @SocketIOBearer()`);
        } else {
            admitted = await this.adopt(socket, token);
        }

        return admitted;
    }

    /** The channels of the routes bound on a socket just connected. */
    serve(socket: Socket): void {
        for (const route of this.routes) {
            socket.on(route.channel, (message: unknown, ack: unknown) => {
                void this.answer(route, socket, typeof message === 'function' ? undefined : message, typeof message === 'function' ? message : ack);
            });
        }
    }

    /** A message of a channel answered in its ack. */
    private async answer(route: IRestSocketRoute, socket: Socket, message: unknown, ack: unknown): Promise<void> {
        const response = await this.responseOf(route, socket, message);

        if (typeof ack === 'function') {
            ack(response);
        }
    }

    /** The REST method called with the request made of the message, once its guards let it through; its answer —
     * `MapOutputToSocketIO` —, or the answer of its failure. */
    private async responseOf(route: IRestSocketRoute, socket: Socket, message: unknown): Promise<ISocketIORestResponse> {
        await this.adoptRefreshed(route, socket, message);

        const request = this.requestOf(route, socket, message);
        const response = new RestSocketResponse();
        let answer: ISocketIORestResponse;

        try {
            await this.activate(route, request, response);

            const body = await route.handler(request, response);

            answer = { statusCode: route.statusCode, headers: response.headers, body };
        } catch (error: unknown) {
            answer = (this.options.errorOf ?? defaultErrorOf)(error, route.channel);

            if (answer.statusCode >= HttpStatus.INTERNAL_SERVER_ERROR) {
                this.logger.error(`${route.channel} → ${answer.statusCode}`, error instanceof Error ? error.stack : String(error));
            }
        }

        return answer;
    }

    /** The refreshed token a message carries (`SOCKET_BEARER_FIELD`), adopted BEFORE the message is served, so this
     * message already presents it; refused, the current token stays. */
    private async adoptRefreshed(route: IRestSocketRoute, socket: Socket, message: unknown): Promise<void> {
        const refreshed = typeof message === 'object' && message !== null ? (message as Record<string, unknown>)[SOCKET_BEARER_FIELD] : undefined;

        if (typeof refreshed === 'string' && refreshed !== '' && this.bearerService.enabled === true && (await this.adopt(socket, refreshed)) === false) {
            this.logger.warn(`${route.channel} : ${SOCKET_BEARER_FIELD} refused on ${socket.id} — current token kept`);
        }
    }

    /** A token checked by the bearer and, when valid, kept on the socket with its identity. */
    private async adopt(socket: Socket, token: string): Promise<boolean> {
        const user = token === '' ? null : await this.bearerService.verify(token);

        if (user !== null) {
            this.tokens.set(socket, token);
            socket.data.user = user;
        }

        return user !== null;
    }

    /** The guards of the route, as REST runs them (`GuardsConsumer`, the context of the request and the response): the
     * first to refuse answers — by its own exception, or by the 403 of a `false`. */
    private async activate(route: IRestSocketRoute, request: IRestSocketRequest, response: RestSocketResponse): Promise<void> {
        const activated = await this.guardsConsumer.tryActivate(route.guards, [request, response], route.instance, route.method, 'http');

        if (activated === false) {
            throw new ForbiddenException(FORBIDDEN_MESSAGE);
        }
    }

    /** The message as REST would have received it: its path parameters taken out (a parameter of the wrong form is an
     * empty one) and put in its path, the rest the query of a GET or a DELETE, the body otherwise; the headers of the
     * socket, and its token as `Authorization: Bearer`. */
    private requestOf(route: IRestSocketRoute, socket: Socket, message: unknown): IRestSocketRequest {
        const rest: Record<string, unknown> = { ...(typeof message === 'object' && message !== null ? message : {}) };
        const params: Record<string, string> = {};
        const headers: Record<string, string | undefined> = {};
        const isQuery = route.verb === 'get' || route.verb === 'delete';
        const token = this.tokens.get(socket);

        // The reserved field of a refreshed token, already adopted: kept out of the query and the body, it is not a REST
        // parameter.
        delete rest[SOCKET_BEARER_FIELD];

        for (const name of route.names) {
            const value = rest[name];

            params[name] = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
            delete rest[name];
        }

        for (const [name, value] of Object.entries(this.options.headersOf?.(socket) ?? {})) {
            headers[name.toLowerCase()] = value;
        }

        // The token of the socket replaces an `authorization` of `headersOf`: the bearer of the socket is the one checked.
        if (token !== undefined) {
            headers.authorization = `Bearer ${token}`;
        }

        return {
            method: route.verb.toUpperCase(),
            path: `${this.options.prefix ?? ''}${route.path.replace(/:(\w+)/g, (_match: string, name: string) => {
                return encodeURIComponent(params[name] ?? '');
            })}`,
            headers,
            params,
            query: isQuery === true ? rest : {},
            body: isQuery === true ? {} : rest,
        };
    }

    /** The routes of a method of a controller — one per path it is declared on; none when the method is not a route, or
     * a route of a verb the socket does not carry. The call through Nest is made WITHOUT its guards: the bridge runs
     * them itself (`activate`), the controller's and the method's included. */
    private routesOf(wrapper: InstanceWrapper, instance: Record<string, unknown>, controller: Function, methodName: string): IRestSocketRoute[] {
        const method = instance[methodName];
        const requestMethod = typeof method === 'function' ? this.reflector.get<RequestMethod | undefined>(METHOD_METADATA, method) : undefined;
        const verb = requestMethod === undefined ? undefined : VERB_OF_METHOD[requestMethod];
        let routes: IRestSocketRoute[] = [];

        if (typeof method === 'function' && requestMethod !== undefined && verb !== undefined) {
            const statusCode = this.reflector.get<number | undefined>(HTTP_CODE_METADATA, method) ?? (requestMethod === RequestMethod.POST ? HttpStatus.CREATED : HttpStatus.OK);
            const guards = this.guardsOf(wrapper, controller, method);
            const handler = this.contextCreatorOf(wrapper).create(
                instance,
                method as (...args: unknown[]) => unknown,
                methodName,
                ROUTE_ARGS_METADATA,
                PARAMS_FACTORY,
                undefined,
                undefined,
                { guards: false, interceptors: true, filters: false },
                'http',
            ) as IRestSocketRoute['handler'];

            routes = this.pathsOf(controller, method).map((path) => {
                return {
                    channel: `${verb}:${path}`,
                    verb,
                    path,
                    names: [...path.matchAll(/:(\w+)/g)].map((match) => {
                        return match[1];
                    }),
                    statusCode,
                    guards,
                    instance,
                    method: method as (...args: unknown[]) => unknown,
                    handler,
                };
            });
        }

        return routes;
    }

    /** The `ExternalContextCreator` of Nest, told the module of the controller: on its own it looks for the module of an
     * instance among the PROVIDERS (`getContextModuleKey`) — a controller is none, the key is empty, and every enhancer
     * given as a class (a pipe of a parameter, `@UsePipes`, `@UseInterceptors`) is dropped without a word. With the key
     * of the module, Nest resolves them where it instantiated them, as on REST. */
    private contextCreatorOf(wrapper: InstanceWrapper): ExternalContextCreator {
        const moduleKey = wrapper.host?.token ?? '';

        return Object.create(this.externalContextCreator, {
            getContextModuleKey: {
                value: (): string => {
                    return moduleKey;
                },
            },
        }) as ExternalContextCreator;
    }

    /** The guards of a route, in the order REST runs them (`GuardsContextCreator`): the global ones, the controller's,
     * the method's. */
    private guardsOf(wrapper: InstanceWrapper, controller: Function, method: Function): CanActivate[] {
        return [
            ...this.applicationConfig.getGlobalGuards(),
            ...this.declaredGuardsOf(wrapper, controller),
            ...this.declaredGuardsOf(wrapper, method),
        ];
    }

    /** The guards `@UseGuards` declares on a controller or on a method: an instance as it is, a class by its instance in
     * the module of the controller, where Nest instantiated it — absent, the application does not start. */
    private declaredGuardsOf(wrapper: InstanceWrapper, target: Function): CanActivate[] {
        const declared = this.reflector.get<(CanActivate | Function)[] | undefined>(GUARDS_METADATA, target) ?? [];

        return declared.map((guard) => {
            let instance: CanActivate | undefined;

            if (typeof guard === 'function') {
                instance = wrapper.host?.injectables.get(guard)?.instance as CanActivate | undefined;
            } else {
                instance = guard;
            }

            if (instance === undefined) {
                throw new Error(`RestSocketBridge: guard ${typeof guard === 'function' ? guard.name : String(guard)} of ${target.name} not found in the module of its controller`);
            }

            return instance;
        });
    }

    /** The paths of a route (`/items/:id`): its controller's paths by its own. */
    private pathsOf(controller: Function, method: Function): string[] {
        const prefixes = segmentsOf(this.reflector.get<string | string[] | undefined>(PATH_METADATA, controller));
        const suffixes = segmentsOf(this.reflector.get<string | string[] | undefined>(PATH_METADATA, method));

        return prefixes.flatMap((prefix) => {
            return suffixes.map((suffix) => {
                return `/${[prefix, suffix].filter((segment) => {
                    return segment !== '';
                }).join('/')}`;
            });
        });
    }

    /** `@SocketIOEnable()` on the controller or on the method. */
    private isEnabled(controller: Function, method: unknown): boolean {
        return this.reflector.get<boolean | undefined>(SOCKET_IO_ENABLE_KEY, controller) === true
            || (typeof method === 'function' && this.reflector.get<boolean | undefined>(SOCKET_IO_ENABLE_KEY, method) === true);
    }
}
