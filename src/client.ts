/* client.ts — transport core + assembly of resource namespaces. */
import { logger } from "./utils/logging";
import { API_URL, UPLOAD_URL } from "./utils/consts";
import { Auth, TokenPersistError } from "./auth/auth";
import {
    BoostyError,
    defaultHttpClient,
    retryAfterSeconds,
    type ApiCore,
    type HTTPClient,
    type RequestOptions,
} from "./http";

/* Resource modules */
import { PostsResource } from "./resources/posts";
import { CommentsResource } from "./resources/comments";
import { BlogResource } from "./resources/blog";
import { UserResource } from "./resources/user";
import { MediaResource } from "./resources/media";
import { SocialResource } from "./resources/social";
import { FeedResource } from "./resources/feed";
import { MessagingResource } from "./resources/messaging";
import { IncomeResource } from "./resources/income";
import { StatsResource } from "./resources/stats";
import { SearchResource } from "./resources/search";
import { TargetsResource } from "./resources/targets";
import { BundlesResource } from "./resources/bundles";
import { CatalogResource } from "./resources/catalog";
import { PromosResource } from "./resources/promos";
import { ShowcaseResource } from "./resources/showcase";
import { StreamsResource } from "./resources/streams";

/* Types for legacy aliases */
import type { Post } from "./types/post";
import type { CommentsResponse } from "./types/comment";

/** Removes keys with null/undefined values from a plain object (for query/body). */
function stripNullish(obj: Record<string, unknown>): Record<string, unknown> {
    return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== null && v !== undefined));
}

/** Adds headers over the defaults whatever their letter case: fetch would join two spellings into one value. */
function mergeHeaders(defaults: Record<string, string>, extra: Record<string, string> = {}): Record<string, string> {
    const given = new Set(Object.keys(extra).map((name) => name.toLowerCase()));
    return { ...Object.fromEntries(Object.entries(defaults).filter(([name]) => !given.has(name.toLowerCase()))), ...extra };
}

/** Waits for work shared with other requests only as long as this one may take. The work itself goes on. */
function within<T>(limit: AbortSignal | undefined, work: Promise<T>): Promise<T> {
    if (!limit) return work;
    return new Promise((resolve, reject) => {
        const stop = () => reject(limit.reason);
        if (limit.aborted) stop();
        else limit.addEventListener("abort", stop, { once: true });
        void work.then(resolve, reject).finally(() => limit.removeEventListener("abort", stop));
    });
}

/** Timers hold 2^31-1 ms at most; a longer one fires at once. */
const MAX_TIMEOUT_MS = 2 ** 31 - 1;

export interface APIOptions {
    auth?: Auth;
    httpClient?: HTTPClient;
    /**
     * Milliseconds to wait for an answer, 60 000 by default, 0 for no limit. A write that timed out may still have
     * gone through: check before you repeat it.
     */
    timeoutMs?: number;
}

export class API implements ApiCore {
    private httpClient: HTTPClient;
    private readonly timeoutMs: number;
    private warnedAnonymous401 = false;
    public auth: Auth;

    /* Resource namespaces (full coverage of the internal API) */
    public readonly posts: PostsResource;
    public readonly comments: CommentsResource;
    public readonly blog: BlogResource;
    public readonly user: UserResource;
    public readonly media: MediaResource;
    public readonly social: SocialResource;
    public readonly feed: FeedResource;
    public readonly messaging: MessagingResource;
    public readonly income: IncomeResource;
    public readonly stats: StatsResource;
    public readonly search: SearchResource;
    public readonly targets: TargetsResource;
    public readonly bundles: BundlesResource;
    public readonly catalog: CatalogResource;
    public readonly promos: PromosResource;
    public readonly showcase: ShowcaseResource;
    public readonly streams: StreamsResource;

    /**
     * `new API()` reads `./auth.json` (anonymous if there is none); `new API({ auth })` takes an `Auth`
     * from `Auth.fromCookies`, `Auth.fromTokens` or `interactiveLogin`. The positional form
     * `new API(httpClient, auth)` still works.
     */
    constructor(options?: APIOptions);
    constructor(httpClient?: HTTPClient, auth?: Auth);
    constructor(first?: HTTPClient | APIOptions, auth?: Auth) {
        const options: APIOptions =
            typeof (first as HTTPClient | undefined)?.request === "function"
                ? { httpClient: first as HTTPClient, auth }
                : { ...(first as APIOptions | undefined), ...(auth ? { auth } : {}) };
        this.httpClient = options.httpClient ?? defaultHttpClient;
        this.auth = options.auth ?? new Auth();
        const timeoutMs = options.timeoutMs ?? 60_000;
        this.timeoutMs = Number.isFinite(timeoutMs) && timeoutMs > 0 ? Math.min(timeoutMs, MAX_TIMEOUT_MS) : 0;

        this.posts = new PostsResource(this);
        this.comments = new CommentsResource(this);
        this.blog = new BlogResource(this);
        this.user = new UserResource(this);
        this.media = new MediaResource(this);
        this.social = new SocialResource(this);
        this.feed = new FeedResource(this);
        this.messaging = new MessagingResource(this);
        this.income = new IncomeResource(this);
        this.stats = new StatsResource(this);
        this.search = new SearchResource(this);
        this.targets = new TargetsResource(this);
        this.bundles = new BundlesResource(this);
        this.catalog = new CatalogResource(this);
        this.promos = new PromosResource(this);
        this.showcase = new ShowcaseResource(this);
        this.streams = new StreamsResource(this);
    }

    /**
     * Single entry point for sending requests.
     * - params/json/form: null/undefined keys are dropped (important for Boosty routing);
     * - anon: do not send Authorization even if a token is present (public access);
     * - 401 → one refresh + retry (protected from infinite recursion via _retried);
     * - empty response → null, an HTML page instead of an answer → BoostyError;
     * - a redirect of a write is an error: fetch would repeat it as a GET and report success.
     */
    async request<T = any>(method: string, path: string, options: RequestOptions = {}): Promise<T> {
        const { params, json, form, body: binary, upload = false, anon = false, signal, _retried = false } = options;

        /* "@host/x" glued to the API address is another host, and the token would go there. */
        if (!path.startsWith("/")) throw new TypeError(`Invalid path: ${JSON.stringify(path)} must start with "/"`);

        /* One limit for everything the caller waits for, a refresh by another request or process included. */
        const limit = signal ?? (this.timeoutMs > 0 ? AbortSignal.timeout(this.timeoutMs) : undefined);

        limit?.throwIfAborted();
        /* A token of the caller's own is not ours to refresh. */
        const managed = !anon && !Object.keys(options.headers ?? {}).some((name) => name.toLowerCase() === "authorization");

        /* Proactive refresh before the request if the token has expired (authorized only). */
        if (managed && _retried) {
            await within(limit, this.auth.ensureSaved());
        } else if (managed) {
            try {
                await within(limit, this.auth.ensureFresh(this.httpClient, API_URL));
            } catch (e) {
                // Losing a rotated refresh token silently would kill the session on restart: surface it
                if (e instanceof TokenPersistError || limit?.aborted) throw e;
                logger.warn(`Proactive refresh failed, continuing with the current token: ${String(e)}`);
            }
        }

        const url = new URL(`${upload ? UPLOAD_URL : API_URL}${path}`);
        if (params) {
            Object.entries(params)
                .filter(([, v]) => v !== null && v !== undefined)
                .forEach(([k, v]) => url.searchParams.append(k, String(v)));
        }

        const defaults: Record<string, string> = { ...this.auth.headers };
        if (anon) delete defaults["Authorization"];

        const init: RequestInit = { method, redirect: method === "GET" ? "follow" : "error" };
        if (limit) init.signal = limit;

        if (json !== undefined) {
            const payload = Array.isArray(json) ? json : stripNullish(json as Record<string, unknown>);
            init.body = JSON.stringify(payload);
            defaults["Content-Type"] = "application/json";
        } else if (form !== undefined) {
            const usp = new URLSearchParams();
            Object.entries(form)
                .filter(([, v]) => v !== null && v !== undefined)
                .forEach(([k, v]) => usp.append(k, String(v)));
            init.body = usp.toString();
            defaults["Content-Type"] = "application/x-www-form-urlencoded";
        } else if (binary !== undefined) {
            init.body = binary;
            defaults["Content-Type"] = "application/octet-stream";
        }
        init.headers = mergeHeaders(defaults, options.headers);

        // Query values can carry personal data (search strings, e-mails): log the route only
        logger.debug(`${method} ${url.origin}${url.pathname}`);
        const response = await this.httpClient.request(url.toString(), init);

        // An anonymous client has nothing to refresh: its 401 is a plain BoostyError below
        if (response.status === 401 && managed && !_retried && this.auth.isAuthenticated && this.auth.canRefresh) {
            // Sent with a token another request has already replaced: retry, a second refresh would spend a rotated token
            if (this.auth.headers["Authorization"] === defaults["Authorization"]) {
                logger.warn("Token expired (401), refreshing via refresh_token and retrying...");
                await within(limit, this.auth.refreshAuthData(this.httpClient, API_URL));
            }
            return this.request<T>(method, path, { ...options, signal: limit, _retried: true });
        }

        // Without auth.json in the working directory the client runs anonymous: say so once instead of a bare 401
        if (response.status === 401 && !anon && !this.auth.isAuthenticated && !this.warnedAnonymous401) {
            this.warnedAnonymous401 = true;
            logger.warn("401 and this client has no token: log in with `npx boosty-api login`, or check the auth file path and its contents");
        }

        const body = await this.parseResponse(response);

        if (!response.ok) {
            throw new BoostyError(response.status, body, retryAfterSeconds(response.headers.get("Retry-After")));
        }

        return body as T;
    }

    /** Safe response parsing: 204/empty body → null, non-JSON → text. A page with status 200 did not come from the API. */
    private async parseResponse(response: Response): Promise<unknown> {
        if (response.status === 204) return null;
        const text = await response.text();
        if (!text) return null;
        try {
            return JSON.parse(text);
        } catch {
            if (response.ok && /^\s*</.test(text)) {
                throw new BoostyError(response.status, { error: "not_an_api_answer", error_description: "got a web page, the request may not have reached the API" });
            }
            logger.warn(`Response is not JSON (status ${response.status}, ${text.length} chars)`);
            return text;
        }
    }

    /* ────────────────────────────────────────────────────────────────────────── */
    /* Legacy aliases — backward compatibility with old code (examples/demo.ts etc.) */
    /* ────────────────────────────────────────────────────────────────────────── */

    /** @deprecated use api.posts.get(...) */
    async getPost(blogName: string, postId: string, commentsLimit?: number, replyLimit?: number): Promise<Post> {
        return this.posts.get(blogName, postId, { commentsLimit, replyLimit });
    }

    /** @deprecated use api.comments.list(...) */
    async getPostComments(
        blogName: string,
        postId: string,
        options: { offset?: string; limit?: number; replyLimit?: number; order?: string } = {}
    ): Promise<CommentsResponse> {
        return this.comments.list(blogName, postId, options);
    }
}

export { BoostyError };
