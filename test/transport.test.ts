/* What a request does with redirects, timeouts, pages instead of answers and server limits. */
import { expect, test } from "bun:test";
import { API, Auth, BoostyError, MemoryAuthDataResolver } from "../src";

function setup(answer: (init: RequestInit) => Response | Promise<Response>, options: { timeoutMs?: number } = {}) {
    const calls: { url: string; init: RequestInit }[] = [];
    const api = new API({
        auth: new Auth(new MemoryAuthDataResolver()),
        httpClient: { request: async (url, init) => (calls.push({ url, init }), answer(init)) },
        ...options,
    });
    return { api, calls };
}

const PAGE = "<!DOCTYPE html><html><body>Checking your browser</body></html>";

test("a web page with status 200 is an error: nothing was written", async () => {
    const { api } = setup(() => new Response(PAGE));
    for (const write of [
        () => api.messaging.sendMessage(1, []), () => api.posts.delete("blog", "id"), () => api.posts.pin("blog", "id"),
        () => api.comments.create("blog", "id", []), () => api.user.setLocale("en"),
    ]) {
        await expect(write()).rejects.toThrow("got a web page");
    }
    /* Plain text is not a page: it may be the whole answer of the endpoint. */
    expect(await setup(() => new Response("ok")).api.request<unknown>("POST", "/v1/x")).toBe("ok");
});

test("writes do not follow redirects, reads do", async () => {
    const { api, calls } = setup(() => Response.json({}));
    for (const method of ["GET", "POST", "PUT", "DELETE"]) await api.request(method, "/v1/x");
    expect(calls.map((call) => call.init.redirect)).toEqual(["follow", "error", "error", "error"]);
});

test("a path cannot turn into another host", async () => {
    const { api, calls } = setup(() => Response.json({}));
    for (const path of ["@evil.example/x", ".evil.example/x", "v1/x", ":443@evil.example/"]) {
        await expect(api.request("GET", path)).rejects.toThrow(TypeError);
    }
    expect(calls).toHaveLength(0);
});

test("a silent server is given up on, and the limit can be changed or replaced", async () => {
    /* Bun does not keep the event loop alive for AbortSignal.timeout alone; a real request has its socket for that. */
    const silent = (init: RequestInit) => new Promise<Response>((_, reject) => {
        if (init.signal?.aborted) return reject(init.signal.reason);
        const socket = setTimeout(() => {}, 5000);
        init.signal?.addEventListener("abort", () => (clearTimeout(socket), reject(init.signal!.reason)));
    });
    await expect(setup(silent, { timeoutMs: 30 }).api.request("GET", "/v1/x")).rejects.toThrow();

    const own = new AbortController();
    const pending = setup(silent).api.request("GET", "/v1/x", { signal: own.signal });
    own.abort(new Error("cancelled"));
    await expect(pending).rejects.toThrow("cancelled");

    const { api, calls } = setup(() => Response.json({}), { timeoutMs: 0 });
    await api.request("GET", "/v1/x");
    expect(calls[0]!.init.signal).toBeUndefined();
});

test("own headers replace the defaults in any letter case", async () => {
    const { api, calls } = setup(() => Response.json({}));
    await api.request("POST", "/v1/x", { json: {}, headers: { authorization: "Bearer OTHER", "content-type": "text/plain", "USER-AGENT": "mine" } });
    const sent = new Headers(calls[0]!.init.headers);
    expect(["Authorization", "Content-Type", "User-Agent"].map((name) => sent.get(name))).toEqual(["Bearer OTHER", "text/plain", "mine"]);
});

test("odd limits are no limit or the longest one, not an instant failure", async () => {
    for (const timeoutMs of [Infinity, 2 ** 31, NaN, -5]) {
        const { api } = setup(() => new Promise((done) => setTimeout(() => done(Response.json({ ok: 1 })), 10)), { timeoutMs });
        expect(await api.request<unknown>("GET", "/v1/x")).toEqual({ ok: 1 });
    }
});

test("429 says how long to wait", async () => {
    const wait = async (value?: string) => {
        const { api } = setup(() => Response.json({ error: "too_many" }, { status: 429, headers: value ? { "Retry-After": value } : {} }));
        return ((await api.request("GET", "/v1/x").catch((e) => e)) as BoostyError).retryAfter;
    };
    expect(await wait("30")).toBe(30);
    const byDate = await wait(new Date(Date.now() + 20_000).toUTCString());
    expect(byDate).toBeGreaterThan(17);
    expect(byDate).toBeLessThanOrEqual(21);
    expect(await wait("1.5")).toBe(2);
    for (const odd of ["soon", "-5", "soon 5"]) expect(await wait(odd)).toBeUndefined();
    expect(await wait()).toBeUndefined();
});

test("an error body of another shape stays readable", () => {
    expect(new BoostyError(400, { error: { code: 7 } }).message).toBe('Boosty API 400: {"code":7}');
    expect(new BoostyError(502, PAGE).message).toBe("Boosty API 502: Unknown error");
});
