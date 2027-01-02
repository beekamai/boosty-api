import { AsyncLocalStorage } from "node:async_hooks";
import { ABCAuthDataResolver, AuthData, INSPECT, type AuthCookies, type AuthTokens } from "./auth-data";
import { FileAuthDataResolver } from "./file-auth-data-resolver";
import { MemoryAuthDataResolver } from "./memory-auth-data-resolver";
import { DEFAULT_USER_AGENT } from "../utils/consts";
import { logger } from "../utils/logging";
import { BoostyError, retryAfterSeconds, type HTTPClient } from "../http";

export interface AuthOptions {
    /**
     * Called with the new token set after every refresh, awaited before the request goes on. Boosty rotates
     * refresh tokens, so the old one stops working: persist the new set here, or the session is lost on restart.
     * Until it succeeds, every request fails with `TokenPersistError` and the call is retried before each one.
     */
    onRefresh?: (tokens: AuthTokens) => void | Promise<void>;
}

/** The tokens were refreshed but could not be stored (`cause` has why). The new tokens are in `auth.tokens`. */
export class TokenPersistError extends Error {
    constructor(cause: unknown) {
        // The cause's message is left out: storage errors may quote the values they failed on
        super("Tokens were refreshed but could not be stored; see `cause`. The new tokens are in auth.tokens", { cause });
        this.name = "TokenPersistError";
    }
}

const REFRESH_TIMEOUT_MS = 30_000;

/** How long a refused refresh token is not sent again: every request would otherwise try it twice. */
const REJECTED_FOR_MS = 60_000;

/** Sets of tokens one refresh tries: memory, the store, and whatever another process puts there meanwhile. */
const MAX_ATTEMPTS = 5;

/**
 * Active while onRefresh runs: its own API calls must not wait for the store that is waiting for them. An object,
 * because work that onRefresh leaves running keeps this context, and must be able to refresh later.
 */
const onRefreshScope = new AsyncLocalStorage<{ active: boolean }>();
const insideOnRefresh = () => onRefreshScope.getStore()?.active === true;

/** Boosty refused the refresh token itself, as opposed to an outage. */
const isRejection = (e: unknown) => e instanceof BoostyError && (e.statusCode === 400 || e.statusCode === 401);

export class Auth {
    private authResolver: ABCAuthDataResolver;
    private authData: AuthData;
    private readonly onRefresh?: AuthOptions["onRefresh"];
    /** The refresh in flight: concurrent callers share it, so a rotated refresh token is never spent twice. */
    private refreshing: Promise<void> | null = null;
    /** Bumped by every rotation. A store is done once both the resolver and onRefresh hold the newest one. */
    private generation = 0;
    private resolverGeneration = 0;
    private callbackGeneration = 0;
    /** The store in flight: callers join it; a newer generation queues behind it, so an older set never lands last. */
    private storing: { generation: number; promise: Promise<void> } | null = null;
    private warnedMemoryOnly = false;
    /** The set replaced by an older copy of the same session from the store: to go back to if that copy is refused. */
    private superseded: AuthData | null = null;
    /** Refresh tokens this client has used up: a store that still offers one has nothing new. */
    private readonly spent = new Set<string>();
    private readonly rejected = new Map<string, { until: number; error: BoostyError }>();
    private saving: Promise<void> | null = null;

    constructor(authResolver?: ABCAuthDataResolver, options: AuthOptions = {}) {
        this.authResolver = authResolver ?? new FileAuthDataResolver();
        this.authData = this.authResolver.loadAuthData();
        // console.dir skips the custom inspect below and would print the tokens
        for (const key of ["authResolver", "authData", "superseded", "spent", "rejected"]) {
            Object.defineProperty(this, key, { enumerable: false });
        }
        this.onRefresh = options.onRefresh;
    }

    /** Auth from tokens kept by the app (env, database); nothing is read from or written to disk. */
    static fromTokens(tokens: AuthTokens, options: AuthOptions & { userAgent?: string } = {}): Auth {
        return new Auth(new MemoryAuthDataResolver(AuthData.fromTokens(tokens, options.userAgent ?? null)), options);
    }

    /**
     * Auth from the browser session: the `Cookie` header of any boosty.to request copied from DevTools
     * (`auth=…; _clientId=…`), or the two cookie values. Kept in memory; use `onRefresh` to persist.
     */
    static fromCookies(cookies: string | AuthCookies, options: AuthOptions & { userAgent?: string } = {}): Auth {
        return new Auth(new MemoryAuthDataResolver(AuthData.fromCookies(cookies, options.userAgent ?? null)), options);
    }

    /** Whether an access token is present (non-anonymous mode). */
    get isAuthenticated(): boolean {
        return !this.authData.anonymous;
    }

    /** Token has expired or is about to expire. */
    get isExpired(): boolean {
        return this.authData.isExpired;
    }

    /** Whether a 401 can be answered with a refresh: not without a refresh token, and not from inside `onRefresh`. */
    get canRefresh(): boolean {
        return Boolean(this.authData.refresh_token) && !insideOnRefresh();
    }

    /** The current token set (changes after every refresh), or null in anonymous mode. */
    get tokens(): AuthTokens | null {
        return this.authData.toTokens();
    }

    get headers(): Record<string, string> {
        // Defaulted in memory only: a write here would bypass the generation bookkeeping of refreshed tokens
        this.authData.user_agent ??= DEFAULT_USER_AGENT;
        const headers: Record<string, string> = { "User-Agent": this.authData.user_agent };
        if (this.authData.access_token) {
            headers["Authorization"] = `Bearer ${this.authData.access_token}`;
        }
        return headers;
    }

    /** Tokens from a refresh are not stored yet (the resolver or onRefresh failed). */
    get unsaved(): boolean {
        return this.resolverGeneration !== this.generation || this.callbackGeneration !== this.generation;
    }

    /** Before every authorized request: stores tokens a previous refresh could not, or throws TokenPersistError. */
    async ensureSaved(): Promise<void> {
        if (!this.unsaved || insideOnRefresh()) return;
        this.saving ??= this.exclusive(() => this.persist()).finally(() => {
            this.saving = null;
        });
        await this.saving;
    }

    /** Proactive refresh: when the access token has expired or only a refresh token is left. */
    async ensureFresh(httpClient: HTTPClient, apiUrl: string): Promise<void> {
        await this.ensureSaved();
        if (this.canRefresh && (this.isExpired || !this.isAuthenticated)) {
            await this.refreshAuthData(httpClient, apiUrl);
        }
    }

    refreshAuthData(httpClient: HTTPClient, apiUrl: string): Promise<void> {
        this.refreshing ??= this.refresh(httpClient, apiUrl).finally(() => {
            this.refreshing = null;
        });
        return this.refreshing;
    }

    private async refresh(httpClient: HTTPClient, apiUrl: string): Promise<void> {
        try {
            await this.authResolver.assertWritable?.();
        } catch (cause) {
            throw new Error("Not refreshing the tokens: the new ones could not be saved, and the old ones stop working", { cause });
        }

        await this.exclusive(async () => {
            if (this.adoptStored()) return;
            const response = await this.requestUsableTokens(httpClient, apiUrl);
            if (!response) return;

            this.spent.add(this.authData.refresh_token!);
            /* fromResponseData mutates the same object the resolver holds, so saveAuthData() persists the new fields. */
            this.authData.fromResponseData(response);
            this.superseded = null;
            this.generation++;
            await this.persist();
        });
    }

    /** Resolvers written before 0.7 as plain objects have no `exclusive`. */
    private exclusive<T>(task: () => Promise<T>): Promise<T> {
        return this.authResolver.exclusive ? this.authResolver.exclusive(task) : task();
    }

    /** New tokens, or null if a refused attempt showed that another process has refreshed in the meantime. */
    private async requestUsableTokens(httpClient: HTTPClient, apiUrl: string): Promise<Record<string, any> | null> {
        for (let attempt = 1; ; attempt++) {
            const token = this.authData.refresh_token;
            try {
                return await this.requestTokens(httpClient, apiUrl);
            } catch (e) {
                if (!isRejection(e) || attempt === MAX_ATTEMPTS) throw e;
                if (this.adoptStored()) return null;
                if (this.authData.refresh_token !== token) continue;
                if (!this.superseded) throw e;
                this.useAuthData(this.superseded);
            }
        }
    }

    /**
     * Re-reads the store, unless it holds an older set than memory. True if another process has already refreshed:
     * its tokens are taken as they are, one more refresh would kill them for that process.
     * A missing or broken store does not replace a working set: it is written back with the next save.
     */
    private adoptStored(): boolean {
        if (this.unsaved) return false;

        const current = this.authData;
        const stored = this.readStore();
        if (!stored?.refresh_token || stored.refresh_token === current.refresh_token || this.isUsedUp(stored.refresh_token)) {
            this.useAuthData(stored?.refresh_token === current.refresh_token && stored ? stored : current);
            return false;
        }

        this.switchTo(stored);
        return !stored.anonymous && !stored.isExpired;
    }

    /** Takes the set from the store. The one it replaces is kept only if it is newer and of the same session. */
    private switchTo(stored: AuthData): void {
        const current = this.authData;
        /* Another login replaces this one: going back to it would act for the wrong account. */
        const olderCopy = stored.device_id !== null && stored.device_id === current.device_id && (stored.expiryMs ?? Infinity) < (current.expiryMs ?? 0);
        this.useAuthData(stored);
        this.superseded = olderCopy ? current : null;
    }

    private readStore(): AuthData | null {
        try {
            return this.authResolver.loadAuthData();
        } catch {
            return null;
        }
    }

    private isUsedUp(token: string): boolean {
        return this.spent.has(token) || (this.rejected.get(token)?.until ?? 0) > Date.now();
    }

    private useAuthData(authData: AuthData): void {
        if (authData === this.superseded) this.superseded = null;
        this.authData = authData;
        this.authResolver.authData = authData;
    }

    private async requestTokens(httpClient: HTTPClient, apiUrl: string): Promise<Record<string, any>> {
        const token = this.authData.refresh_token;
        if (!token) throw new Error("No refresh token was found to refresh auth data");
        const rejected = this.rejected.get(token);
        if (rejected && Date.now() < rejected.until) throw rejected.error;

        /* Boosty /oauth/token/ accepts ONLY application/x-www-form-urlencoded (JSON → invalid_param). */
        const body = new URLSearchParams({
            device_id: this.authData.device_id ?? "",
            device_os: "web",
            grant_type: "refresh_token",
            refresh_token: token,
        });
        const response = await httpClient.request(`${apiUrl}/oauth/token/`, {
            method: "POST",
            headers: {
                ...this.headers,
                "Content-Type": "application/x-www-form-urlencoded",
            },
            body: body.toString(),
            // A redirect with 307 or 308 would send the token on to another host
            redirect: "error",
            // A hung refresh would hold every later request behind the shared promise
            signal: AbortSignal.timeout(REFRESH_TIMEOUT_MS),
        });

        let responseData: Record<string, any> = {};
        try {
            responseData = (await response.json()) as Record<string, any>;
        } catch {
            // Parse errors quote the input; the status below says enough
        }
        if (!response.ok) {
            // Only the error fields: the rest of an error body is not needed and is never logged
            const short = (v: unknown) => (typeof v === "string" ? v.slice(0, 200) : undefined);
            const error = new BoostyError(response.status, { error: short(responseData?.error) ?? "refresh_failed", error_description: short(responseData?.error_description) }, retryAfterSeconds(response.headers?.get("Retry-After") ?? null));
            if (isRejection(error)) this.rejected.set(token, { until: Date.now() + REJECTED_FOR_MS, error });
            throw error;
        }
        return responseData;
    }

    /** Stores the newest tokens: joins a store of the same generation, queues behind an older one. */
    private persist(): Promise<void> {
        if (this.storing?.generation === this.generation) return this.storing.promise;
        const previous = this.storing?.promise.catch(() => {}) ?? Promise.resolve();
        const entry = { generation: this.generation, promise: previous.then(() => this.store()) };
        this.storing = entry;
        entry.promise
            .finally(() => {
                if (this.storing === entry) this.storing = null;
            })
            .catch(() => {});
        return entry.promise;
    }

    /** Writes the current set to the resolver and onRefresh independently; each step is skipped once it holds it. */
    private async store(): Promise<void> {
        if (!this.unsaved) return;
        const generation = this.generation;
        let failure: unknown = null;
        if (this.resolverGeneration !== generation) {
            try {
                if (!this.yieldToNewLogin()) await this.authResolver.saveAuthData();
                this.resolverGeneration = generation;
            } catch (e) {
                failure = e;
            }
        }
        if (this.callbackGeneration !== generation) {
            try {
                /* Read only now: a new login in the store may have replaced the refreshed set. */
                const tokens = this.authData.toTokens();
                if (this.onRefresh && tokens) await this.runOnRefresh(tokens);
                else if (!this.onRefresh && this.authResolver instanceof MemoryAuthDataResolver && !this.warnedMemoryOnly) {
                    this.warnedMemoryOnly = true;
                    logger.warn("Tokens were refreshed and are kept in memory only: pass onRefresh to store them, or the session is lost on restart");
                }
                this.callbackGeneration = generation;
            } catch (e) {
                failure ??= e;
            }
        }
        if (failure !== null) throw new TokenPersistError(failure);
    }

    /** Somebody logged in again while the save was pending: their session stays, the refreshed one is dropped. */
    private yieldToNewLogin(): boolean {
        const refreshed = this.authData;
        const stored = this.readStore();
        const token = stored?.refresh_token;
        if (!stored || !token || token === refreshed.refresh_token || this.spent.has(token) || this.rejected.has(token)) {
            this.useAuthData(refreshed);
            return false;
        }
        this.switchTo(stored);
        return true;
    }

    private async runOnRefresh(tokens: AuthTokens): Promise<void> {
        const scope = { active: true };
        try {
            await onRefreshScope.run(scope, () => this.onRefresh!(tokens));
        } finally {
            scope.active = false;
        }
    }

    toJSON(): Record<string, unknown> {
        return { authenticated: this.isAuthenticated, tokens: this.isAuthenticated ? "[redacted]" : null };
    }

    [INSPECT](): string {
        return `Auth { ${this.isAuthenticated ? "tokens: [redacted]" : "anonymous"} }`;
    }
}
