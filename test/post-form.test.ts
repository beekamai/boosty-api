/* Resources against a fake HTTP client: what goes on the wire and how responses are wrapped. */
import { expect, test } from "bun:test";
import { API, Auth, AuthData, ABCAuthDataResolver } from "../src";

/** Anonymous auth kept in memory: the default resolver reads and rewrites ./auth.json. */
class MemoryResolver extends ABCAuthDataResolver {
    loadAuthData(): AuthData {
        return (this.authData = new AuthData());
    }
    saveAuthData(): void {}
}

test("post forms preserve optional editor fields on create and update", async () => {
    const calls: RequestInit[] = [];
    const api = new API({
        async request(_url, init) {
            calls.push(init);
            return new Response("{}");
        },
    }, new Auth(new MemoryResolver()));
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
