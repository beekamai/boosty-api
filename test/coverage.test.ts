/* Wire format of the methods taken from the web client: what each one sends, and what it refuses to send. */
import { expect, test } from "bun:test";
import { API, Auth, MemoryAuthDataResolver, textBlock, type EditedBundle } from "../src";

function setup(body: unknown = {}) {
    const calls: { line: string; url: URL; init: RequestInit }[] = [];
    const api = new API({
        auth: new Auth(new MemoryAuthDataResolver()),
        httpClient: {
            async request(target, init) {
                const url = new URL(target);
                const sent = typeof init.body === "string" ? init.body : "";
                calls.push({ url, init, line: [init.method, decodeURIComponent(url.pathname + url.search), decodeURIComponent(sent)].filter(Boolean).join(" ") });
                return Response.json(body);
            },
        },
    });
    return { api, calls };
}

const BUNDLE: EditedBundle = { title: "T", description: "D", price: 0, sorting: "manual", hidden: false };
const P = "/v1/blog/b";

const WIRE: [(api: API) => Promise<unknown>, string][] = [
    [(a) => a.blog.addToBlacklist("b", 7), "PUT /v1/blacklist/7 blog_url=b"],
    [(a) => a.blog.removeFromBlacklist("b", 7), "DELETE /v1/blacklist/7?blog_url=b"],
    [(a) => a.blog.setSubscriberNote("b", 7, "vip"), `POST ${P}/subscriber/7/profile/note/ note=vip`],
    [(a) => a.blog.update("b", { title: "T", description: [] }), `PUT ${P} title=T&data=[]`],
    [(a) => a.blog.setReactionsEnabled("b", true), `PUT ${P}/reaction/enable deny_reactions=false`],
    [(a) => a.blog.setReactions("b", ["like", "moai"]), `PUT ${P}/reaction/available reactions=["like","moai"]`],
    [(a) => a.blog.follow("b"), `POST ${P}/follow`],
    [(a) => a.blog.unsubscribe("b", { keepFollow: true }), `POST ${P}/unsubscribe keep_follow=true`],
    [(a) => a.bundles.edit("b", "x", BUNDLE), `PUT ${P}/bundle/x title=T&description=D&price=0&sorting=manual&hidden=false`],
    [(a) => a.bundles.addPosts("b", "x", ["p", "q"]), `POST ${P}/bundle/x/post/ add_post_ids=p,q`],
    [(a) => a.bundles.removePost("b", "x", "p"), `DELETE ${P}/bundle/x/post/p`],
    [(a) => a.bundles.publish("b", "x"), `POST ${P}/bundle/x/publish`],
    [(a) => a.bundles.resetDraft("b", "x"), `POST ${P}/bundle/x/reset_draft`],
    [(a) => a.bundles.delete("b", "x"), `DELETE ${P}/bundle/x`],
    [(a) => a.messaging.dialog(5), "GET /v1/dialog/5"],
    [(a) => a.messaging.deleteMessages(5, [1, 2]), "DELETE /v1/dialog/5/message?message_ids=1,2&for_all=false"],
    [(a) => a.messaging.markMessageRead(9), "POST /v1/dialog/message/9/read"],
    [(a) => a.messaging.broadcastAudience("b", { levelIds: [1, 2], cancelled: true }), "POST /v1/dialog/blog/b/broadcast/contact/?limit=100&offset=0 subscription_level_ids=1,2&paid_subscription_canceled=true"],
    [(a) => a.messaging.broadcast("b", [], { all: true }), "POST /v1/dialog/blog/b/broadcast/message/ all_subscribers=true&notify_users_by_email=false&data=[]"],
    [(a) => a.messaging.broadcast("b", [], { levelIds: [3], excludeUserIds: [4] }, { price: 50 }), "POST /v1/dialog/blog/b/broadcast/message/ subscription_level_ids=3&all_subscribers=false&exclude_subscriber_ids=4&price=50&notify_users_by_email=false&data=[]"],
    [(a) => a.promos.discountPost("b", "p", { percent: 20, maxActivations: 5 }), `POST ${P}/post/p/promo/ value=20&max_activation_count=5&access_new_subscriber=true&access_old_paid_subscriber=true&access_other_level_subscriber=true`],
    [(a) => a.promos.discountBundle("b", "x", { percent: 20, forNewSubscribers: false }), `POST ${P}/bundle/x/promo/ value=20&access_new_subscriber=false&access_old_paid_subscriber=true&access_other_level_subscriber=true`],
    [(a) => a.promos.finish("b", 3), `POST ${P}/promo/3/finish`],
    [(a) => a.showcase.get("b").catch(() => {}), `GET ${P}/showcase`],
    [(a) => a.showcase.items("b", { onlyVisible: true }), `GET ${P}/showcase/items/?limit=20&only_visible=true`],
    [(a) => a.showcase.setEnabled("b", false), `PUT ${P}/showcase/status is_enabled=false`],
    [(a) => a.showcase.setVisible("b", [1, 2], true), `PUT ${P}/showcase/items/ ids=1,2&is_visible=true`],
    [(a) => a.showcase.move("b", 1, 0), `PUT ${P}/showcase/1/position position=0`],
    [(a) => a.streams.sendChatMessage("b", []), `POST ${P}/video_stream/chat data=[]`],
    [(a) => a.streams.deleteChatMessage("b", 4), `DELETE ${P}/video_stream/chat/4`],
    [(a) => a.streams.ban("b", 7, 600), `POST ${P}/video_stream/ban user_id=7&period=600&by_stream=false&is_permanent=false`],
    [(a) => a.streams.ban("b", 7, "stream"), `POST ${P}/video_stream/ban user_id=7&by_stream=true&is_permanent=false`],
    [(a) => a.streams.ban("b", 7, "forever"), `POST ${P}/video_stream/ban user_id=7&by_stream=false&is_permanent=true&clean_messages=true`],
    [(a) => a.streams.unban("b", 7), `DELETE ${P}/video_stream/ban?user_id=7&by_stream=false`],
    [(a) => a.streams.stopWords("b"), `GET ${P}/video_stream/chat/stop_word`],
    [(a) => a.streams.addStopWord("b", "w"), `POST ${P}/video_stream/chat/stop_word word=w`],
    [(a) => a.streams.removeStopWord("b", "w"), `DELETE ${P}/video_stream/chat/stop_word?word=w`],
    [(a) => a.streams.moderators("b", { limit: 5 }), `GET ${P}/video_stream/moderator?limit=5`],
    [(a) => a.streams.addModerator("b", 7), `POST ${P}/video_stream/moderator user_id=7`],
    [(a) => a.streams.removeModerator("b", 7), `DELETE ${P}/video_stream/moderator/7`],
    [(a) => a.messaging.dialogs({ sortBy: "unread", sortOrder: "desc", query: "x", levelIds: [1] }).catch(() => {}), "GET /v1/dialog/?sort_by=unread&sort_order=desc&chunk=x&level_ids=1"],
    [(a) => a.messaging.messages(5, { offset: 100, reverse: true }).catch(() => {}), "GET /v1/dialog/5/message/?offset=100&reverse=true"],
    [(a) => a.messaging.messages(5, { reverse: true }).catch(() => {}), `GET /v1/dialog/5/message/?offset=${Number.MAX_SAFE_INTEGER}&reverse=true`],
    [(a) => a.messaging.messages(5).catch(() => {}), "GET /v1/dialog/5/message/"],
    [(a) => a.blog.subscribers("b", { status: ["active"], offset: 20, userIds: [7] }).catch(() => {}), `GET ${P}/subscribers?offset=20&status=active&user_ids=7`],
];

test("every method sends what the web client sends", async () => {
    for (const [call, line] of WIRE) {
        const { api, calls } = setup();
        await call(api);
        expect(calls.map((c) => c.line)).toEqual([line]);
    }
});

test("reads lift their lists and refuse answers without them", async () => {
    const reads: [(api: API) => Promise<unknown>, unknown, unknown][] = [
        [async (a) => (await a.blog.tags("b"))[0]?.title, { data: [{ id: 1, title: "t", count: 2 }] }, "t"],
        [async (a) => (await a.blog.subscriberProfile("b", 7)).note, { data: { profile: { note: "vip" } } }, "vip"],
        [async (a) => (await a.catalog.get()).popular[0]?.blogUrl, { data: { categories: [], popular: [{ blogUrl: "x" }], floors: [] } }, "x"],
        [async (a) => (await a.catalog.category("art")).authors[0]?.blogUrl, { data: { authors: [{ blogUrl: "x" }], isLast: true } }, "x"],
        [async (a) => (await a.catalog.recommendations())[0]?.blogUrl, { data: { authors: [{ author: { blogUrl: "x" }, recommendationInfo: { source: "s" } }] } }, "x"],
        [async (a) => (await a.showcase.get("b")).isEnabled, { data: { isEnabled: true, counters: {} } }, true],
        [async (a) => (await a.messaging.dialog(1)).messages?.data[0]?.id, { id: 1, messages: { data: [{ id: 7 }], extra: {} } }, 7],
        [async (a) => (await a.catalog.recentlyViewed()).length, { data: { blogs: [] } }, 0],
        [async (a) => (await a.media.counters("b")).image, { data: { mediaCounters: { image: 3 } } }, 3],
        [async (a) => (await a.promos.list("b")).data[0]?.id, { data: { promos: [{ id: 4 }] } }, 4],
        [async (a) => (await a.streams.chat("b")).data.length, { data: [{ id: 1 }], extra: {} }, 1],
        [async (a) => (await a.bundles.createDraft("b")).id, { data: { bundle: { id: "x" } } }, "x"],
    ];
    for (const [read, body, value] of reads) {
        expect(await read(setup(body).api)).toEqual(value);
        await expect(read(setup(null).api)).rejects.toThrow("Unexpected Boosty response");
    }
    expect(await setup(null).api.streams.current("b")).toBeNull();
    expect((await setup({ id: "s" }).api.streams.current("b"))?.id).toBe("s");
});

test("nothing is sent when the audience, a setting or an id is missing", async () => {
    const { api, calls } = setup();
    const refused: (() => Promise<unknown>)[] = [
        () => api.messaging.broadcast("b", [textBlock("hi")], {}),
        /* An empty computed list must not widen the circle, and "everyone" must not hide behind a filter. */
        () => api.messaging.broadcast("b", [textBlock("hi")], { levelIds: [], spentFrom: 1 }),
        () => api.messaging.broadcast("b", [textBlock("hi")], { userIds: [], levelIds: [5] }),
        () => api.messaging.broadcast("b", [textBlock("hi")], { all: true, levelIds: [5] }),
        () => api.messaging.broadcast("b", [textBlock("hi")], { all: true, userIds: [7] }),
        () => api.messaging.broadcast("b", [textBlock("hi")], { cancelled: false }),
        () => api.messaging.broadcastAudience("b", { levelIds: [] }),
        () => api.messaging.broadcast("b", [textBlock("hi")], undefined as never),
        () => api.blog.update("b", { title: "T" } as never),
        () => api.bundles.edit("b", "x", { ...BUNDLE, price: undefined } as never),
        () => api.bundles.edit("b", "x", { ...BUNDLE, price: NaN }),
        () => api.promos.discountPost("b", "p", { percent: 0 }),
        () => api.promos.discountPost("b", "p", { percent: 100 }),
        () => api.promos.discountPost("b", "p", { percent: 20, maxActivations: NaN }),
        () => api.promos.discountPost("b", "p", { percent: 20, endTime: Date.now() + 86_400_000 }),
        () => api.promos.discountPost("b", "p", { percent: 20, endTime: 1 }),
        () => api.streams.ban("b", 7, 0),
        () => api.blog.addToBlacklist("b", undefined as never),
        () => api.media.upload(new Blob([]), "image"),
    ];
    for (const call of refused) await expect(call()).rejects.toThrow(TypeError);
    await api.messaging.deleteMessages(5, []);
    await api.bundles.addPosts("b", "x", []);
    await api.showcase.setVisible("b", [], false);
    expect(calls).toEqual([]);
});

test("a file goes up in parts to the upload host and is completed", async () => {
    const { api, calls } = setup({ fileId: "f1", url: "https://images/f1" });
    const size = 5 * 1024 * 1024 + 10;
    expect(await api.media.upload(new Blob([new Uint8Array(size)]), "image", { blogName: "b" })).toEqual({ id: "f1", url: "https://images/f1" });
    expect(calls.map((c) => `${c.init.method} ${c.url.href}`)).toEqual([
        "POST https://upload.boosty.to/image", "POST https://upload.boosty.to/upload/f1", "POST https://upload.boosty.to/upload/f1", "POST https://upload.boosty.to/upload/f1/complete",
    ]);
    const headers = calls.map((c) => c.init.headers as Record<string, string>);
    expect(headers[0]).toMatchObject({ "Content-Type": "application/json", "X-Blog": "b" });
    expect(headers.slice(1, 3).map((h) => [h["X-PartNumber"], h["Content-Type"]])).toEqual([["1", "application/octet-stream"], ["2", "application/octet-stream"]]);
    expect(calls.slice(1, 3).map((c) => (c.init.body as Blob).size)).toEqual([5 * 1024 * 1024, 10]);

    await expect(setup({}).api.media.upload(new Blob(["x"]), "image")).rejects.toThrow("no fileId");
});
