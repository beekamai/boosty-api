/* http.ts — transport layer and the API core contract. */
/* Kept separate so resource modules (api/*.ts) depend on the ApiCore interface */
/* rather than the concrete API class — this breaks the circular dependency. */
import type { Auth } from "./auth/auth";

/** Low-level HTTP client. Defaults to native fetch (Bun / Node 18+). */
export interface HTTPClient {
    request(url: string, options: RequestInit): Promise<Response>;
}

/** Boosty API response error. Carries the HTTP status and the parsed response body. */
export class BoostyError extends Error {
    readonly statusCode: number;
    readonly body: unknown;
    /** Seconds to wait before the next request, if the server said so (usually with a 429). */
    readonly retryAfter?: number;

    constructor(statusCode: number, body: unknown, retryAfter?: number) {
        const errObj = (body ?? {}) as Record<string, unknown>;
        const text = (value: unknown) => (value === undefined || value === null ? "" : typeof value === "string" ? value : JSON.stringify(value));
        const errName = text(errObj["error"]) || "Unknown error";
        const errDesc = text(errObj["error_description"]);
        super(`Boosty API ${statusCode}: ${errName}${errDesc ? ` — ${errDesc}` : ""}`);
        this.name = "BoostyError";
        this.statusCode = statusCode;
        this.body = body;
        if (retryAfter !== undefined) this.retryAfter = retryAfter;
    }
}

/** `Retry-After` in seconds: the header holds either a number or a date. */
export function retryAfterSeconds(header: string | null): number | undefined {
    if (!header) return undefined;
    const value = header.trim();
    if (/^\d+(\.\d+)?$/.test(value)) return Math.ceil(Number(value));
    /* Date.parse reads a date even into "-5": only the real thing, "Wed, 21 Oct 2026 07:28:00 GMT", may pass. */
    const seconds = /^[a-z]{3,9}, /i.test(value) ? (Date.parse(value) - Date.now()) / 1000 : NaN;
    return Number.isFinite(seconds) ? Math.max(0, Math.ceil(seconds)) : undefined;
}

/** Default implementation on native fetch. node-fetch is no longer needed. */
export const defaultHttpClient: HTTPClient = {
    request: (url, options) => fetch(url, options),
};

/** Options for a single API request. None/undefined values inside params/json/form are dropped. */
export interface RequestOptions {
    /** Query parameters. */
    params?: Record<string, unknown>;
    /** Request body as application/json. */
    json?: Record<string, unknown> | unknown[];
    /** Request body as application/x-www-form-urlencoded. */
    form?: Record<string, unknown>;
    /** Raw request body, sent as application/octet-stream. */
    body?: Blob;
    /** Extra headers. */
    headers?: Record<string, string>;
    /** Send to the upload host instead of the API. */
    upload?: boolean;
    /** Force an anonymous request (no Authorization), even if a token is present. */
    anon?: boolean;
    /** Cancels the request. Replaces the client's `timeoutMs`. */
    signal?: AbortSignal;
    /** Internal flag: the request has already been retried after refresh (protects from infinite recursion). */
    _retried?: boolean;
}

/** Encodes one caller-supplied value as a single path segment. */
function pathSegment(value: string | number): string {
    /* Without this check a missing id (e.g. `blogUrl` of an account without a blog) becomes the segment "undefined". */
    if (value === undefined || value === null) throw new TypeError(`Invalid path segment: ${value}`);
    const segment = String(value);
    /* The URL parser resolves "." / ".." (even as %2e%2e) and "" changes the route, so encoding is not enough. */
    /* "/" and "\" are rejected too: no Boosty id has them, and a server that decodes %2F before routing would split the segment. */
    /* Lone surrogates would make encodeURIComponent throw URIError; reject them with the same TypeError. */
    if (segment === "" || segment === "." || segment === ".." || /[/\\]|\p{Surrogate}/u.test(segment)) {
        throw new TypeError(`Invalid path segment: ${JSON.stringify(segment)}`);
    }
    return encodeURIComponent(segment);
}

/**
 * Tagged template for request paths: every interpolated value becomes exactly one encoded segment,
 * so ids like `a?b=c` or `a#b` cannot steer the request to another endpoint. Use it with `api.request`
 * whenever a path carries a value you did not write yourself.
 * @throws TypeError if an interpolated value is undefined, null, "", ".", "..", contains "/" or "\", or a lone UTF-16 surrogate.
 */
export function apiPath(strings: TemplateStringsArray, ...values: Array<string | number>): string {
    return strings.reduce((path, literal, i) => path + pathSegment(values[i - 1]!) + literal);
}

/** Comma-joins a list filter; an empty list is dropped, since `key=` may read as "no filter" instead of "match nothing". */
export function commaList(values?: readonly (string | number)[]): string | undefined {
    return values?.length ? values.join(",") : undefined;
}

/**
 * Transport core contract that resource modules see.
 * Implemented by the API class (client.ts).
 */
export interface ApiCore {
    auth: Auth;
    request<T = any>(method: string, path: string, options?: RequestOptions): Promise<T>;
}

/** Base class for all resource modules. Holds a reference to the core. */
export abstract class BaseResource {
    protected core: ApiCore;
    constructor(core: ApiCore) {
        this.core = core;
    }
}
