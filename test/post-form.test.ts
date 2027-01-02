/* Resources against a fake HTTP client: what goes on the wire and how responses are wrapped. */
import { expect, test } from "bun:test";
import {
    ABCAuthDataResolver, API, Auth, AuthData, buildMessage, configureLogging, EditedPost, linkBlock, NewPost, Post, PostDraft, textBlock,
    type EditedDeferredAccess,
} from "../src";

/** Anonymous auth kept in memory: the default resolver reads and rewrites ./auth.json. */
class MemoryResolver extends ABCAuthDataResolver {
    loadAuthData(): AuthData {
        return (this.authData = new AuthData());
    }
    saveAuthData(): void {}
}

/** Makes `setup` answer 204. */
const NO_BODY = Symbol("204");

/** Everything `posts.update` wants stated. */
const STATE = { title: "title", price: 0, tags: "", deny_comments: false, subscription_level_id: 7 };

function setup(body: unknown = { data: [] }) {
    const calls: RequestInit[] = [];
    const urls: URL[] = [];
    const api = new API({
        async request(url, init) {
            urls.push(new URL(url));
            calls.push(init);
            return body === NO_BODY ? new Response(null, { status: 204 }) : typeof body === "string" ? new Response(body) : Response.json(body);
        },
    }, new Auth(new MemoryResolver()));
    return { api, calls, urls };
}

test("post forms preserve optional editor fields on create and update", async () => {
    const { api, calls } = setup();
    const post = {
        title: "title", tags: "", price: 0, deny_comments: false, wait_video: false,
        subscription_level_id: 42, poll_id: 17, deny_reactions: false, is_showcase_visible: true,
        has_ai_content: false, bundle_ids: ["a", "b"],
    };
    await api.posts.create("blog", { ...post, has_chat: false });
    await api.posts.update("blog", "post", post);
    for (const call of calls) {
        const form = new URLSearchParams(String(call.body));
        expect(form.get("subscription_level_id")).toBe("42");
        expect(form.get("poll_id")).toBe("17");
        expect(form.get("deny_reactions")).toBe("false");
        expect(form.get("is_showcase_visible")).toBe("true");
        expect(form.get("has_ai_content")).toBe("false");
        expect(form.has("has_ai_content_by_moderator")).toBe(false);
        expect(form.get("bundle_ids")).toBe("a,b");
        expect(form.has("has_chat")).toBe(call.method === "POST");
    }
});

test("post constructors keep explicit values and default only missing fields", () => {
    const fields = { title: "title", price: 0, deny_comments: true, wait_video: true, tags: "tag" };
    expect(new EditedPost(fields)).toMatchObject(fields);
    expect(new NewPost({ ...fields, has_chat: true })).toMatchObject({ ...fields, has_chat: true });
    expect(new NewPost()).toMatchObject({ title: "", tags: "", price: 300, has_chat: false });
});

test("post builders typecheck, and omitted content is distinct from an explicit clear", async () => {
    const { api, calls } = setup();
    const post = new EditedPost(STATE);
    post.data = [textBlock("hi"), linkBlock("https://example.org")];
    post.teaser_data = buildMessage(["preview"]);
    await api.posts.update("blog", "id", post);
    await api.posts.update("blog", "id", new EditedPost(STATE));
    await api.posts.update("blog", "id", new EditedPost({ ...STATE, data: [], teaser_data: [] }));
    const [full, omitted, cleared] = calls.map(call => new URLSearchParams(String(call.body)));
    for (const key of ["data", "teaser_data"] as const) {
        expect(full.get(key)).toBe(JSON.stringify(post[key]));
        expect(omitted.has(key)).toBe(false);
        expect(cleared.get(key)).toBe("[]");
    }
});

test("post JSON cannot overwrite the computed text and url", () => {
    const post = new Post({ id: "p", user: { blogUrl: "blog" }, data: [textBlock("hi")], url: "raw", text: "raw" });
    expect(post.url).toBe("https://boosty.to/blog/posts/p");
    expect(post.text[0]).toBe("hi");
});

test("deferred access uses the web form and unwraps data.deferredAccess", async () => {
    const settings = { price: 0, applyTime: 123, isCommentsDenied: false };
    const { api, calls } = setup({ data: { deferredAccess: settings } });
    expect((await api.posts.getDeferredAccess("blog", "id")).data).toMatchObject(settings);
    const saved = await api.posts.updateDeferredAccess("blog", "id", {
        ...settings, subscriptionLevelId: 7, reactionsDisabled: true, isShowcaseVisible: false,
    });
    expect(saved).toMatchObject(settings);
    expect(new Headers(calls[1].headers).get("content-type")).toContain("application/x-www-form-urlencoded");
    expect(Object.fromEntries(new URLSearchParams(String(calls[1].body)))).toEqual({
        price: "0", apply_time: "123", deny_comments: "false",
        subscription_level_id: "7", deny_reactions: "true", is_showcase_visible: "false",
    });
    expect((await setup(settings).api.posts.getDeferredAccess("blog", "id")).data).toMatchObject(settings);
    expect((await setup({ data: settings }).api.posts.getDeferredAccess("blog", "id")).data).toMatchObject(settings);
});

test("both comment reply options send the parent intId as reply_id", async () => {
    const { api, calls } = setup();
    for (const options of [{ replyToId: 9 }, { replyId: 9 }, { replyToId: 8, replyId: 9 }]) {
        await api.comments.create("blog", "post", [textBlock("reply")], options);
    }
    for (const call of calls) {
        const form = new URLSearchParams(String(call.body));
        expect(form.get("reply_id")).toBe("9");
        expect(form.has("reply_to_id")).toBe(false);
    }
});

test("blog and feed use different access filter names and preserve false", async () => {
    const { api, urls } = setup();
    await api.posts.list("blog", { onlyAllowed: false, order: "asc" });
    await api.feed.postsRaw({ onlyAllowed: true, onlyFree: false, tagIds: [4, 8] });
    await api.feed.postsRaw();
    await api.blog.subscriptionLevels("blog", { showDeleted: false });
    expect(urls[0].searchParams.get("is_only_allowed")).toBe("false");
    expect(urls[0].searchParams.get("order")).toBe("asc");
    expect(urls[1].searchParams.get("only_allowed")).toBe("true");
    expect(urls[1].searchParams.get("is_only_free")).toBe("false");
    expect(urls[1].searchParams.get("tags_ids")).toBe("4,8");
    /* Sending false by default would add closed posts to every feed read without options. */
    expect(urls[2].searchParams.has("only_allowed")).toBe(false);
    expect(urls[3].searchParams.get("show_deleted")).toBe("false");
});

test("missing entries do not break post and comment lists", async () => {
    const { api: mixed } = setup({ data: [null, { id: "p", comments: { data: [null, { id: "c" }] } }] });
    const result = await mixed.posts.list("blog");
    expect(result.data).toHaveLength(1);
    expect(result.data?.[0].comments?.data.map(c => c.id)).toEqual(["c"]);
});

test("ignore invalid list entries across media, notifications and account lists", async () => {
    const rows = [null, 2, [], { id: 7 }];
    const { api } = setup({ data: rows });
    for (const response of [
        await api.blog.subscribers("blog"), await api.blog.subscriptionLevels("blog"), await api.blog.blacklist("blog"),
        await api.messaging.messages(1), await api.messaging.dialogs(),
    ]) {
        expect(response.data.map(item => item.id)).toEqual([7]);
    }
    const media = setup({ data: { mediaPosts: rows } });
    expect((await media.api.media.list("blog")).data.map(item => item.id)).toEqual([7]);
    const bell = setup({ data: { notificationStandalone: { events: rows } } });
    expect((await bell.api.messaging.notifications()).events.map(item => item.id)).toEqual([7]);
});

test("a response without the list is an error, never an empty list", async () => {
    const lists: Record<string, (api: API) => Promise<unknown>> = {
        subscribers: (api) => api.blog.subscribers("blog"),
        blacklist: (api) => api.blog.blacklist("blog"),
        levels: (api) => api.blog.subscriptionLevels("blog"),
        posts: (api) => api.posts.list("blog"),
        comments: (api) => api.comments.list("blog", "id"),
        replies: (api) => api.comments.replies("blog", "id", 1),
        media: (api) => api.media.list("blog"),
        dialogs: (api) => api.messaging.dialogs(),
        messages: (api) => api.messaging.messages(1),
        bundles: (api) => api.bundles.list("blog"),
        bundlePosts: (api) => api.bundles.posts("blog", "id"),
        feed: (api) => api.feed.posts(),
    };
    configureLogging({ level: "silent" });
    try {
        for (const [name, read] of Object.entries(lists)) {
            for (const body of [NO_BODY, null, "<html>busy</html>", {}, { error: "busy" }, { data: { items: [{ id: 1 }] }, total: 120 }, { data: "x" }, { data: null, error: "busy" }]) {
                await expect(read(setup(body).api), `${name} ${String(JSON.stringify(body))}`).rejects.toThrow(/no list at|got a web page/);
            }
        }
    } finally {
        configureLogging({ level: "default" });
    }
    expect((await setup({ data: [] }).api.blog.subscribers("blog")).data).toEqual([]);
    await expect(setup({ data: [1, 2, 3] }).api.blog.subscribers("blog")).rejects.toThrow("no objects in the list");
    await expect(setup(NO_BODY).api.bundles.get("blog", "id")).rejects.toThrow("no bundle");
});

test("skipped list entries are reported", async () => {
    const warnings: string[] = [];
    configureLogging({ logger: { debug() {}, info() {}, warn: (m) => warnings.push(m), error() {} } });
    try {
        await setup({ data: [null, { id: 1 }, 2] }).api.blog.subscribers("blog");
    } finally {
        configureLogging({ logger: null });
    }
    expect(warnings).toEqual(["Skipped 2 malformed Subscriber item(s) in a response"]);
});

test("update sends nothing until price, tags, comments and the level are stated", async () => {
    const { api, calls } = setup();
    await expect(api.posts.update("blog", "id", new EditedPost({ title: "New title" }))).rejects.toThrow("Missing price, tags, deny_comments");
    await expect(api.posts.saveDraft("blog", new EditedPost({ title: "New title" }), { deferredAccess: null })).rejects.toThrow("Missing price, tags, deny_comments");
    for (const key of Object.keys(STATE)) {
        for (const value of [undefined, ...(typeof STATE[key as keyof typeof STATE] === "number" ? [NaN, ""] : [])]) {
            await expect(api.posts.update("blog", "id", new EditedPost({ ...STATE, [key]: value }))).rejects.toThrow(key);
        }
    }
    expect(calls).toHaveLength(0);

    await api.posts.update("blog", "id", new EditedPost({ ...STATE, subscription_level_id: null }));
    const form = new URLSearchParams(String(calls[0].body));
    expect(form.get("price")).toBe("0");
    expect(form.has("subscription_level_id")).toBe(false);
});

test("create refuses a post whose price or level got lost", async () => {
    const { api, calls } = setup();
    const base = { title: "t", price: 0 };
    const read = new Post({ id: "p", ...base, tags: [{ title: "a" }], isCommentsDenied: true, subscriptionLevel: { id: 7 } });
    const lost: [Record<string, unknown>, string][] = [
        [{ ...base, price: undefined }, "Missing price"],
        [{ ...base, price: NaN }, "Invalid price"],
        [{ ...base, price: "" }, "Invalid price"],
        [{ ...base, subscription_level_id: undefined }, "Invalid subscription_level_id"],
        [{ ...base, subscription_level_id: NaN }, "Invalid subscription_level_id"],
        [{ ...base, subscriptionLevelId: 7 }, "Unexpected subscriptionLevelId"],
        [{ ...read }, "Unexpected subscriptionLevel"],
        [{ ...base, tags: read.tags }, "Invalid tags"],
        [{ ...base, publish_time: NaN }, "Invalid publish_time"],
        [{ ...base, publish_time: "" }, "Invalid publish_time"],
    ];
    for (const [fields, message] of lost) await expect(api.posts.create("blog", new NewPost(fields))).rejects.toThrow(message);
    expect(calls).toHaveLength(0);

    await api.posts.create("blog", new NewPost({ ...base, data: [{ type: "image", id: "", isInvalid: true }] }));
    expect(new URLSearchParams(String(calls.pop()!.body)).get("data")).toContain('"is_invalid":true');
    await api.posts.create("blog", new NewPost(base));
    await api.posts.create("blog", new NewPost({ ...base, subscription_level_id: null }));
    for (const call of calls) expect(new URLSearchParams(String(call.body)).has("subscription_level_id")).toBe(false);
});

test("the defaults of NewPost never reach an existing post or a draft", async () => {
    const { api, calls } = setup();
    const post = new NewPost({ title: "t", subscription_level_id: 7 });
    await expect(api.posts.update("blog", "id", post)).rejects.toThrow("use EditedPost");
    await expect(api.posts.saveDraft("blog", post, { deferredAccess: null })).rejects.toThrow("use EditedPost");
    expect(calls).toHaveLength(0);
});

test("fromPost carries the whole state of a post over and changes only what is asked", async () => {
    const post = new Post({
        id: "p", title: "Old", price: 900, data: [textBlock("body")], teaser: [textBlock("teaser")], tags: [{ id: 1, title: "a" }, { id: 2, title: "b" }],
        isCommentsDenied: true, isWaitingVideo: false, publishTime: 1900000000, advertiserInfo: null, subscriptionLevel: { id: 7 }, poll: { id: 17 },
        reactionsDisabled: true, isShowcaseVisible: false, hasAIContent: true, bundleIds: ["x", "y"],
    });
    const { api, calls } = setup();
    await api.posts.update("blog", "p", EditedPost.fromPost(post, { title: "New" }));
    expect(Object.fromEntries(new URLSearchParams(String(calls[0].body)))).toEqual({
        title: "New", price: "900", data: JSON.stringify(post.data), teaser_data: JSON.stringify(post.teaser), tags: "a,b",
        deny_comments: "true", wait_video: "false", publish_time: "1900000000", subscription_level_id: "7", poll_id: "17",
        deny_reactions: "true", is_showcase_visible: "false", has_ai_content: "true", bundle_ids: "x,y",
    });
    /* The background Boosty generates must not come back as the author's choice; a broken attachment is marked the site's way. */
    const auto = { type: "image", id: "auto", rendition: "teaser_auto_background" };
    const broken = { type: "image", id: "", isInvalid: true, error: "gone" };
    await api.posts.update("blog", "p", EditedPost.fromPost(new Post({ ...post, data: [broken], teaser: [textBlock("t"), auto, { type: "image", id: "own" }] })));
    const sent = new URLSearchParams(String(calls[1].body));
    expect(JSON.parse(sent.get("teaser_data")!).map((block: { id?: string }) => block.id)).toEqual([undefined, "own"]);
    expect(JSON.parse(sent.get("data")!)).toEqual([{ type: "image", id: "00000000-0000-0000-0000-000000000000", is_invalid: true }]);

    expect(() => EditedPost.fromPost(new Post({ ...post, hasAccess: false, data: [] }))).toThrow("without access");
    expect(() => EditedPost.fromPost(post, { publishTime: 5, isCommentsDenied: false })).toThrow("Unexpected publishTime, isCommentsDenied");
    for (const subscriptionLevel of [{ name: "gold" }, 7]) {
        await expect(api.posts.update("blog", "p", EditedPost.fromPost(new Post({ ...post, subscriptionLevel })))).rejects.toThrow("subscription_level_id");
    }
    /* A post that did not load has no price: nothing may be sent for it. */
    await expect(api.posts.update("blog", "p", EditedPost.fromPost(new Post({}), { title: "New" }))).rejects.toThrow("Missing price");
    expect(calls).toHaveLength(2);
});

test("deferred access read from the API keeps its level when saved back", async () => {
    const read = { price: 0, applyTime: 123, isCommentsDenied: true, subscriptionLevel: { id: 7, name: "level" } };
    const { api, calls } = setup({ data: { deferredAccess: read } });
    const current = (await api.posts.getDeferredAccess("blog", "id")).data!;

    await api.posts.updateDeferredAccess("blog", "id", { ...current, applyTime: 456 });
    await api.posts.updateDeferredAccess("blog", "id", { ...current, subscriptionLevelId: 9 });
    await api.posts.updateDeferredAccess("blog", "id", { ...current, subscriptionLevelId: null });

    /* The API has no key for "no level", and that must not get in the way of saving the settings back. */
    const open = setup({ data: { deferredAccess: { price: 0, applyTime: 1, isCommentsDenied: false } } });
    await open.api.posts.updateDeferredAccess("blog", "id", { ...(await open.api.posts.getDeferredAccess("blog", "id")).data!, applyTime: 2 });
    expect(Object.fromEntries(new URLSearchParams(String(open.calls[1].body)))).toEqual({ price: "0", apply_time: "2", deny_comments: "false" });

    const [moved, changed, cleared] = calls.slice(1).map((call) => new URLSearchParams(String(call.body)));
    expect(Object.fromEntries(moved)).toEqual({ price: "0", apply_time: "456", deny_comments: "true", subscription_level_id: "7" });
    expect(changed.get("subscription_level_id")).toBe("9");
    expect(cleared.has("subscription_level_id")).toBe(false);
});

test("deferred access with an unknown level or missing settings is not sent", async () => {
    const full = { price: 0, applyTime: 1, isCommentsDenied: false };
    for (const body of [NO_BODY, { data: { deferredAccess: null } }, { data: [] }]) {
        const { api, calls } = setup(body);
        const current = (await api.posts.getDeferredAccess("blog", "id")).data;
        expect(current).toBeNull();
        await expect(api.posts.updateDeferredAccess("blog", "id", { ...current, price: 900 } as EditedDeferredAccess)).rejects.toThrow("Missing applyTime, isCommentsDenied");
        expect(calls).toHaveLength(1);
    }
    const { api, calls } = setup();
    const level = { id: 7 };
    for (const settings of [
        full, { ...full, subscription_level_id: 7 }, { ...full, subscriptionLevel: {} }, { ...full, subscriptionLevel: { id: null } },
        { ...full, subscriptionLevel: null, subscription_level_id: 7 }, { ...full, subscriptionLevel: level, subscription_level_id: 9 },
        { ...full, subscriptionLevel: level, subscriptionLevelId: undefined }, { ...full, subscriptionLevelId: NaN },
    ]) {
        await expect(api.posts.updateDeferredAccess("blog", "id", settings as EditedDeferredAccess)).rejects.toThrow("subscriptionLevelId");
    }
    await expect(api.posts.updateDeferredAccess("blog", "id", { ...full, applyTime: NaN, subscriptionLevelId: 7 } as EditedDeferredAccess)).rejects.toThrow("applyTime");
    expect(calls).toHaveLength(0);
});

test("a write that went through does not fail on an empty or unknown answer", async () => {
    const full = { price: 0, applyTime: 1, isCommentsDenied: false, subscriptionLevelId: null };
    configureLogging({ level: "silent" });
    try {
        for (const body of [NO_BODY, "ok", { data: "ok" }, { data: true }]) {
            const { api } = setup(body);
            await api.posts.updateDeferredAccess("blog", "id", full);
        }
    } finally {
        configureLogging({ level: "default" });
    }
    await setup(NO_BODY).api.posts.create("blog", new NewPost({ title: "t" }));
    await setup(NO_BODY).api.posts.update("blog", "id", new EditedPost(STATE));
    await setup(NO_BODY).api.comments.create("blog", "id", []);
    await setup(NO_BODY).api.messaging.createDialog(1);
});

test("drafts: null without one, and the saved form matches the editor", async () => {
    expect(await setup({ data: { postDraft: null } }).api.posts.getDraft("blog")).toBeNull();
    expect(await setup({ data: { postDraft: { id: "d", title: "t" } } }).api.posts.getDraft("blog")).toBeInstanceOf(PostDraft);

    const { api, calls } = setup({ data: { post: { id: "p" } } });
    await api.posts.saveDraft("blog", new EditedPost(STATE), {
        lastUpdatedAt: 5, deferredAccess: { price: 0, applyTime: 9, isCommentsDenied: false, subscriptionLevelId: 7 } as EditedDeferredAccess,
    });
    const form = new URLSearchParams(String(calls[0].body));
    expect(calls[0].method).toBe("PUT");
    expect(form.get("last_updated_at")).toBe("5");
    expect(JSON.parse(form.get("deferred_access")!)).toEqual({ price: 0, apply_time: 9, deny_comments: false, subscription_level_id: 7 });
    expect((await api.posts.publishDraft("blog", 100)).id).toBe("p");
    await expect(api.posts.publishDraft("blog", NaN)).rejects.toThrow("Invalid publishTime");
    await expect(api.posts.saveDraft("blog", new EditedPost(STATE), {} as never)).rejects.toThrow("Missing deferredAccess");
    /* JSON keeps null, and the web client sends no level instead. */
    await api.posts.saveDraft("blog", new EditedPost(STATE), { deferredAccess: { price: 0, applyTime: 9, isCommentsDenied: false, subscriptionLevelId: null } as EditedDeferredAccess });
    expect(JSON.parse(new URLSearchParams(String(calls[2].body)).get("deferred_access")!)).toEqual({ price: 0, apply_time: 9, deny_comments: false });
    expect([calls[1].method, String(calls[1].body)]).toEqual(["POST", "publish_time=100"]);
});

test("comment edits, pins and removals use the methods of the web client", async () => {
    const { api, calls, urls } = setup({});
    await api.comments.update("blog", "post", "uuid", [textBlock("new")]);
    await api.comments.delete("blog", "post", "uuid");
    await api.comments.restore("blog", "post", "uuid");
    await api.posts.pin("blog", "post");
    await api.posts.unpin("blog", "post");
    await api.posts.deleteDeferredAccess("blog", "post");
    await api.posts.deleteDraft("blog");
    expect(calls.map((call, i) => `${call.method} ${urls[i].pathname.replace("/v1/blog/blog/", "")}`)).toEqual([
        "PUT post/post/comment/uuid", "DELETE post/post/comment/uuid", "PUT post/post/comment/uuid/restore",
        "PUT post/post/pin", "DELETE post/post/pin", "DELETE post/post/deferred_access", "DELETE post_draft",
    ]);
    expect(new URLSearchParams(String(calls[0].body)).get("data")).toBe(JSON.stringify([textBlock("new")]));
});

test("bundles are lifted out of their wrappers", async () => {
    const { api } = setup({ data: { bundles: [{ id: "b" }], bundle: { id: "b" }, bundleItems: [{ id: "p" }] }, extra: { isLast: false, offset: 2 } });
    expect((await api.bundles.list("blog")).map((bundle) => bundle.id)).toEqual(["b"]);
    expect((await api.bundles.get("blog", "b")).id).toBe("b");
    const page = await api.bundles.posts("blog", "b", { offset: 0 });
    expect(page.data[0]).toBeInstanceOf(Post);
    expect(page.extra).toEqual({ isLast: false, offset: 2 });
});
