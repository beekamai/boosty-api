/* Resources against a fake HTTP client: what goes on the wire and how responses are wrapped. */
import { expect, test } from "bun:test";
import { API, Auth, AuthData, ABCAuthDataResolver, EditedPost, NewPost, Post, textBlock, linkBlock, buildMessage } from "../src";

/** Anonymous auth kept in memory: the default resolver reads and rewrites ./auth.json. */
class MemoryResolver extends ABCAuthDataResolver {
    loadAuthData(): AuthData {
        return (this.authData = new AuthData());
    }
    saveAuthData(): void {}
}

function setup(body: unknown = {}) {
    const calls: RequestInit[] = [];
    const urls: URL[] = [];
    const api = new API({
        async request(url, init) {
            urls.push(new URL(url));
            calls.push(init);
            return Response.json(body);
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
    const post = new EditedPost();
    post.data = [textBlock("hi"), linkBlock("https://example.org")];
    post.teaser_data = buildMessage(["preview"]);
    await api.posts.update("blog", "id", post);
    await api.posts.update("blog", "id", new EditedPost());
    await api.posts.update("blog", "id", new EditedPost({ data: [], teaser_data: [] }));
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
    await api.posts.list("blog", { onlyAllowed: false, order: "new" });
    await api.feed.posts({ onlyAllowed: true, onlyFree: false, tagIds: [4, 8] });
    await api.feed.postsRaw();
    await api.blog.subscriptionLevels("blog", { showDeleted: false });
    expect(urls[0].searchParams.get("is_only_allowed")).toBe("false");
    expect(urls[0].searchParams.get("order")).toBe("new");
    expect(urls[1].searchParams.get("only_allowed")).toBe("true");
    expect(urls[1].searchParams.get("is_only_free")).toBe("false");
    expect(urls[1].searchParams.get("tags_ids")).toBe("4,8");
    expect(urls[2].searchParams.get("only_allowed")).toBe("false");
    expect(urls[3].searchParams.get("show_deleted")).toBe("false");
});

test("empty responses and missing entries do not break post and comment lists", async () => {
    const { api } = setup(null);
    expect((await api.posts.list("blog")).data).toEqual([]);
    expect((await api.comments.list("blog", "id")).data).toEqual([]);
    expect((await api.comments.replies("blog", "id", 1)).data).toEqual([]);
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
