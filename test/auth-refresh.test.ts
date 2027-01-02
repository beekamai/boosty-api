/* A refresh token works once: these cases used to spend it and lose the new one. No network, no ./auth.json. */
import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inspect } from "node:util";
import { ABCAuthDataResolver, API, Auth, AuthData, BoostyError, FileAuthDataResolver, type HTTPClient } from "../src";

const now = () => Math.floor(Date.now() / 1000);
const dict = (n: number, expiresAt = now() - 10) => ({ access_token: `AT-${n}`, refresh_token: `RT-${n}`, expires_at: String(expiresAt), device_id: "d", user_agent: "UA" });

/** Boosty with one live session: only the newest access and refresh tokens are accepted. */
function boosty(start = 1, answer: Record<string, unknown> = {}) {
    let live = start;
    const spent: string[] = [];
    const http: HTTPClient = {
        async request(url, init) {
            await new Promise((done) => setTimeout(done, 5));
            if (new URL(url).pathname === "/oauth/token/") {
                const token = new URLSearchParams(String(init.body)).get("refresh_token")!;
                spent.push(token);
                if (token !== `RT-${live}`) return Response.json({ error: "invalid_grant" }, { status: 400 });
                live++;
                return Response.json({ access_token: `AT-${live}`, refresh_token: `RT-${live}`, expires_in: 3600, ...answer });
            }
            const ok = (init.headers as Record<string, string>).Authorization === `Bearer AT-${live}`;
            return Response.json(ok ? { ok: true } : { error: "unauthorized" }, { status: ok ? 200 : 401 });
        },
    };
    return { http, spent, live: () => live };
}

function authFile(content: unknown = dict(1)): string {
    const file = join(mkdtempSync(join(tmpdir(), "boosty-refresh-")), "auth.json");
    writeFileSync(file, typeof content === "string" ? content : JSON.stringify(content));
    return file;
}
const saved = (file: string) => JSON.parse(readFileSync(file, "utf-8"));
const client = (file: string, http: HTTPClient) => new API({ auth: new Auth(new FileAuthDataResolver(file)), httpClient: http });
const outcome = (promise: Promise<unknown>) => Promise.race([promise.then(() => "ok", (e) => e), new Promise((done) => setTimeout(() => done("hung"), 3000))]);

describe("refresh never loses the session", () => {
    test("tokens that could not be saved are not refreshed", async () => {
        class ReadOnly extends FileAuthDataResolver {
            override assertWritable(): void {
                throw new Error("EROFS");
            }
        }
        const { http, spent } = boosty(2);
        const api = new API({ auth: new Auth(new ReadOnly(authFile())), httpClient: http });
        await expect(api.request("GET", "/v1/x")).rejects.toThrow("could not be saved");
        expect(spent).toEqual([]);
    });

    test("clients sharing one file spend each refresh token once", async () => {
        const file = authFile();
        const server = boosty();
        const apis = Array.from({ length: 6 }, () => client(file, server.http));
        expect(await Promise.all(apis.flatMap((api) => [outcome(api.request("GET", "/v1/a")), outcome(api.request("POST", "/v1/b"))]))).toEqual(Array(12).fill("ok"));
        expect(server.spent).toEqual(["RT-1"]);
        expect(saved(file).refresh_token).toBe("RT-2");
        expect(existsSync(`${file}.lock`)).toBe(false);
    });

    test("tokens another process has refreshed are used as they are", async () => {
        const file = authFile(dict(1, now() + 3600));
        const server = boosty(2);
        const api = client(file, server.http);
        writeFileSync(file, JSON.stringify(dict(2, now() + 3600)));
        expect(await outcome(api.request("GET", "/v1/x"))).toBe("ok");
        expect(server.spent).toEqual([]);
    });

    test("a file rolled back to spent tokens does not replace the live ones", async () => {
        const file = authFile();
        const server = boosty();
        const api = client(file, server.http);
        await api.request("GET", "/v1/x");
        (api.auth as unknown as { authData: AuthData }).authData.expires_at = String(now() - 10);
        writeFileSync(file, JSON.stringify(dict(1)));
        expect(await outcome(api.request("GET", "/v1/x"))).toBe("ok");
        expect(server.spent).toEqual(["RT-1", "RT-2"]);
        expect(saved(file).refresh_token).toBe("RT-3");
    });

    test("a lock left by a dead process does not block for good", async () => {
        const file = authFile();
        writeFileSync(`${file}.lock`, "dead");
        utimesSync(`${file}.lock`, now() - 120, now() - 120);
        expect(await outcome(client(file, boosty().http).request("GET", "/v1/x"))).toBe("ok");
    });

    test("a lock that cannot be removed, or comes from the future, does not block for good", async () => {
        const stuck = authFile();
        mkdirSync(`${stuck}.lock`);
        utimesSync(`${stuck}.lock`, now() - 120, now() - 120);
        expect(await outcome(client(stuck, boosty().http).request("GET", "/v1/x"))).toBe("ok");

        const future = authFile();
        writeFileSync(`${future}.lock`, "x");
        utimesSync(`${future}.lock`, now() + 3600, now() + 3600);
        expect(await outcome(client(future, boosty().http).request("GET", "/v1/x"))).toBe("ok");
    });

    test("a request does not wait for a lock longer than its own limit", async () => {
        const file = authFile();
        writeFileSync(`${file}.lock`, "busy");
        const api = new API({ auth: new Auth(new FileAuthDataResolver(file)), httpClient: boosty().http, timeoutMs: 100 });
        const started = performance.now();
        const keep = setTimeout(() => {}, 3000);
        await expect(api.request("GET", "/v1/x")).rejects.toThrow();
        clearTimeout(keep);
        expect(performance.now() - started).toBeLessThan(1000);
        rmSync(`${file}.lock`);
    });

    test("after a new login the old account is never used again", async () => {
        const file = authFile(dict(1, now() + 3600));
        const used: string[] = [];
        const http: HTTPClient = {
            async request(url, init) {
                if (new URL(url).pathname === "/oauth/token/") {
                    used.push(new URLSearchParams(String(init.body)).get("refresh_token")!);
                    return Response.json({ error: "invalid_grant" }, { status: 400 });
                }
                return Response.json({ error: "unauthorized" }, { status: 401 });
            },
        };
        const api = client(file, http);
        const other = { ...dict(7), access_token: "OTHER", refresh_token: "RT-OTHER", device_id: "other-device" };
        writeFileSync(file, JSON.stringify(other));
        expect(await outcome(api.request("POST", "/v1/x"))).toBeInstanceOf(BoostyError);
        expect(used).toEqual(["RT-OTHER"]);
        expect(saved(file).refresh_token).toBe("RT-OTHER");
    });

    test("an older copy of the same session gives way to the one in memory", async () => {
        const file = authFile(dict(2));
        const server = boosty(2);
        const api = client(file, server.http);
        writeFileSync(file, JSON.stringify(dict(1, now() - 5000)));
        expect(await outcome(api.request("GET", "/v1/x"))).toBe("ok");
        expect(server.spent).toEqual(["RT-1", "RT-2"]);
        expect(saved(file).refresh_token).toBe("RT-3");
    });

    test("a refused refresh looks into the file once more: another process may have been faster", async () => {
        const file = authFile();
        const server = boosty(2);
        const http: HTTPClient = {
            request: async (url, init) => {
                /* No shared lock here, as with one file mounted into two containers. */
                if (new URL(url).pathname === "/oauth/token/") writeFileSync(file, JSON.stringify(dict(2, now() + 3600)));
                return server.http.request(url, init);
            },
        };
        expect(await outcome(client(file, http).request("GET", "/v1/x"))).toBe("ok");
        expect(server.spent).toEqual(["RT-1"]);
    });

    test("a save that was put off does not overwrite a new login", async () => {
        const file = authFile();
        let full = true;
        class Full extends FileAuthDataResolver {
            override saveAuthData(): void {
                if (full) throw new Error("ENOSPC");
                super.saveAuthData();
            }
        }
        const api = new API({ auth: new Auth(new Full(file)), httpClient: boosty().http });
        expect(((await outcome(api.request("GET", "/v1/x"))) as Error).name).toBe("TokenPersistError");
        full = false;
        writeFileSync(file, JSON.stringify({ ...dict(9, now() + 3600), refresh_token: "RT-NEW" }));
        await outcome(api.request("GET", "/v1/x"));
        expect(saved(file).refresh_token).toBe("RT-NEW");
        expect(api.auth.tokens?.refreshToken).toBe("RT-NEW");
    });

    test("a put off save goes back to the live tokens if the file holds an older copy, and onRefresh gets what is in use", async () => {
        const file = authFile(dict(5));
        let full = true;
        class Full extends FileAuthDataResolver {
            override saveAuthData(): void {
                if (full) throw new Error("ENOSPC");
                super.saveAuthData();
            }
        }
        const server = boosty(5);
        const api = new API({ auth: new Auth(new Full(file)), httpClient: server.http });
        await outcome(api.request("GET", "/v1/x"));
        full = false;
        writeFileSync(file, JSON.stringify(dict(3, now() - 9000)));
        expect(await outcome(api.request("GET", "/v1/x"))).toBe("ok");
        expect(server.spent).toEqual(["RT-5", "RT-3", "RT-6"]);
        expect(saved(file).refresh_token).toBe("RT-7");

        const told: string[] = [];
        const second = authFile();
        full = true;
        const notified = new API({ auth: new Auth(new Full(second), { onRefresh: (t) => { if (!told.length) { told.push("failed"); throw new Error("down"); } told.push(t.refreshToken); } }), httpClient: boosty().http });
        await outcome(notified.request("GET", "/v1/x"));
        full = false;
        writeFileSync(second, JSON.stringify({ ...dict(9, now() + 3600), refresh_token: "RT-NEW" }));
        await outcome(notified.request("GET", "/v1/x"));
        expect(told).toEqual(["failed", "RT-NEW"]);
    });

    test("a token the caller brings along is not ours to refresh", async () => {
        const server = boosty();
        const api = client(authFile(dict(1, now() + 3600)), server.http);
        const error = await outcome(api.request("GET", "/v1/x", { headers: { authorization: "Bearer OTHER" } }));
        expect((error as BoostyError).statusCode).toBe(401);
        await expect(client(authFile(), server.http).request("GET", "/v1/x", { signal: AbortSignal.abort(new Error("gone")) })).rejects.toThrow("gone");
        expect(server.spent).toEqual([]);
    });

    test("a shorter token set leaves no tail of the old file", async () => {
        const file = authFile(JSON.stringify({ ...dict(1), user_agent: "x".repeat(5000) }));
        const resolver = new FileAuthDataResolver(file);
        resolver.authData = new AuthData(dict(2));
        resolver.saveAuthData();
        expect(readFileSync(file, "utf-8")).toBe(JSON.stringify(dict(2), null, 2));
    });

    test("work that onRefresh leaves running can still refresh later", async () => {
        const server = boosty();
        let later!: Promise<unknown>;
        const auth = Auth.fromTokens({ accessToken: "AT-1", refreshToken: "RT-1", deviceId: "d", expiresAt: now() - 10 }, {
            onRefresh: () => {
                later ??= new Promise((done) => setTimeout(done, 60)).then(() => {
                    (auth as unknown as { authData: AuthData }).authData.expires_at = String(now() - 10);
                    return api.request("GET", "/v1/later");
                });
            },
        });
        const api = new API({ auth, httpClient: server.http });
        await api.request("GET", "/v1/x");
        expect(await outcome(later)).toBe("ok");
        expect(server.spent).toEqual(["RT-1", "RT-2"]);
    });

    test("a resolver written as a plain object still works", async () => {
        const authData = new AuthData(dict(1));
        const plain = { authData, loadAuthData: () => authData, saveAuthData() {} } as unknown as ABCAuthDataResolver;
        expect(await outcome(new API({ auth: new Auth(plain), httpClient: boosty().http }).request("GET", "/v1/x"))).toBe("ok");
    });

    test("the file stays the same after a chdir", async () => {
        const file = authFile();
        const before = process.cwd();
        try {
            process.chdir(join(file, ".."));
            const api = client("auth.json", boosty().http);
            mkdirSync("elsewhere");
            process.chdir("elsewhere");
            await api.request("GET", "/v1/x");
            expect(existsSync("auth.json")).toBe(false);
        } finally {
            process.chdir(before);
        }
        expect(saved(file).refresh_token).toBe("RT-2");
    });

    test("an answer without a lifetime does not cause a refresh per request", async () => {
        for (const expires_in of [undefined, null, "", 0]) {
            const server = boosty(1, { expires_in });
            const api = client(authFile(), server.http);
            for (let i = 0; i < 3; i++) await api.request("GET", "/v1/x");
            expect(server.spent).toEqual(["RT-1"]);
        }
    });

    test("a 401 inside onRefresh is an error, not a deadlock", async () => {
        const server = boosty();
        let inner: unknown;
        const other = new API({ httpClient: { request: async () => Response.json({ error: "unauthorized" }, { status: 401 }) }, auth: Auth.fromTokens({ accessToken: "a", refreshToken: "r", deviceId: "d" }) });
        const auth = Auth.fromTokens({ accessToken: "AT-1", refreshToken: "RT-1", deviceId: "d", expiresAt: now() - 10 }, {
            onRefresh: async () => void (inner = await other.request("GET", "/v1/x").catch((e) => e)),
        });
        expect(await outcome(new API({ auth, httpClient: server.http }).request("GET", "/v1/x"))).toBe("ok");
        expect(inner).toBeInstanceOf(BoostyError);
    });

    test("a refused refresh token is not sent again for every request", async () => {
        const server = boosty(5);
        const api = client(authFile(), server.http);
        for (let i = 0; i < 3; i++) expect(await outcome(api.request("GET", "/v1/x"))).toBeInstanceOf(BoostyError);
        expect(server.spent).toEqual(["RT-1"]);
    });

    test("an async resolver is awaited", async () => {
        const stored: string[] = [];
        class Slow extends ABCAuthDataResolver {
            override authData = new AuthData(dict(1));
            loadAuthData() {
                return this.authData;
            }
            async saveAuthData() {
                await new Promise((done) => setTimeout(done, 20));
                stored.push(this.authData.refresh_token!);
            }
        }
        const api = new API({ auth: new Auth(new Slow()), httpClient: boosty().http });
        await api.request("GET", "/v1/x");
        expect(stored).toEqual(["RT-2"]);
        expect(api.auth.unsaved).toBe(false);
    });
});

describe("auth file contents", () => {
    const blank = { access_token: "", refresh_token: "", expires_at: "", device_id: "", user_agent: "" };

    test("empty strings are anonymous, a lone refresh token is enough, a lone access token works until a 401", async () => {
        expect(new Auth(new FileAuthDataResolver(authFile(blank))).isAuthenticated).toBe(false);

        const revived = client(authFile({ ...blank, refresh_token: "RT-1", device_id: "d" }), boosty().http);
        expect(await outcome(revived.request("GET", "/v1/x"))).toBe("ok");

        const server = boosty(2);
        const error = await outcome(client(authFile({ ...blank, access_token: "AT-1" }), server.http).request("GET", "/v1/x"));
        expect((error as BoostyError).statusCode).toBe(401);
        expect(server.spent).toEqual([]);
    });

    test("a BOM in front is fine", () => {
        expect(new Auth(new FileAuthDataResolver(authFile(`\uFEFF${JSON.stringify(dict(1))}`))).tokens?.refreshToken).toBe("RT-1");
    });

    test("tokens stay out of an inspect that skips custom printers", () => {
        const api = client(authFile(), boosty().http);
        expect(inspect(api, { depth: null, customInspect: false })).not.toMatch(/AT-1|RT-1/);
    });
});
