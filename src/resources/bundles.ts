/* resources/bundles.ts: bundles, the collections of posts sold together. */
/* Posts of a bundle change as a draft: resetDraft, addPosts or removePost, publish. Its settings have no draft. */
import { BaseResource, apiPath, commaList } from "../http";
import { Bundle, BundlePostsResponse, type EditedBundle } from "../types/bundle";
import { listBody, listItems } from "../types/list";

function bundleOf(json: any): Bundle {
    if (!json?.data?.bundle) throw new TypeError("Unexpected Boosty response: no bundle");
    return new Bundle(json.data.bundle);
}

export class BundlesResource extends BaseResource {
    /**
     * Bundles of a blog.
     * @verified GET /v1/blog/{blog}/bundle/ (live 200)
     */
    async list(blogName: string): Promise<Bundle[]> {
        const json = await this.core.request("GET", apiPath`/v1/blog/${blogName}/bundle/`);
        return listItems(listBody(json, "data", "bundles").data.bundles, Bundle);
    }

    /**
     * One bundle.
     * @verified GET /v1/blog/{blog}/bundle/{bundleId} (live 200)
     */
    async get(blogName: string, bundleId: string): Promise<Bundle> {
        const json = await this.core.request("GET", apiPath`/v1/blog/${blogName}/bundle/${bundleId}`);
        return bundleOf(json);
    }

    /**
     * Posts of a bundle.
     * @verified GET /v1/blog/{blog}/bundle/{bundleId}/post/ (live 200)
     */
    async posts(
        blogName: string,
        bundleId: string,
        options: {
            limit?: number;
            offset?: number;
            sorting?: EditedBundle["sorting"];
            commentsLimit?: number;
            replyLimit?: number;
        } = {}
    ): Promise<BundlePostsResponse> {
        const json = await this.core.request("GET", apiPath`/v1/blog/${blogName}/bundle/${bundleId}/post/`, {
            params: {
                full_data: true,
                limit: options.limit,
                offset: options.offset,
                sorting: options.sorting,
                comments_limit: options.commentsLimit,
                reply_limit: options.replyLimit,
            },
        });
        return new BundlePostsResponse(listBody(json, "data", "bundleItems"));
    }

    /**
     * Start a new bundle. Nobody sees it until `publish`.
     * @experimental POST /v1/blog/{blog}/bundle/, from the web client
     */
    async createDraft(blogName: string): Promise<Bundle> {
        return bundleOf(await this.core.request("POST", apiPath`/v1/blog/${blogName}/bundle/`, { form: {} }));
    }

    /**
     * Save the settings of a bundle. On a published one they apply at once, the price included: the web client does not
     * publish after this call.
     * @experimental PUT /v1/blog/{blog}/bundle/{bundleId}, from the web client
     * @throws TypeError unless every setting is stated: the editor sends them all, and a lost price would make it free.
     */
    async edit(blogName: string, bundleId: string, bundle: EditedBundle): Promise<true> {
        const missing = (["title", "description", "price", "sorting", "hidden"] as const).filter((key) => bundle[key] === undefined || bundle[key] === null);
        if (missing.length || !Number.isFinite(bundle.price)) throw new TypeError(`Missing or invalid ${missing.join(", ") || "price"}: state every setting of the bundle`);

        await this.core.request("PUT", apiPath`/v1/blog/${blogName}/bundle/${bundleId}`, {
            form: {
                title: bundle.title,
                description: bundle.description,
                price: bundle.price,
                sorting: bundle.sorting,
                hidden: bundle.hidden,
                thumbnail_id: bundle.thumbnailId,
            },
        });
        return true;
    }

    /**
     * Add posts to a bundle.
     * @experimental POST /v1/blog/{blog}/bundle/{bundleId}/post/, form `add_post_ids`, from the web client
     */
    async addPosts(blogName: string, bundleId: string, postIds: string[]): Promise<true> {
        if (postIds.length === 0) return true;
        await this.core.request("POST", apiPath`/v1/blog/${blogName}/bundle/${bundleId}/post/`, { form: { add_post_ids: commaList(postIds) } });
        return true;
    }

    /**
     * Take a post out of a bundle. The post itself stays.
     * @experimental DELETE /v1/blog/{blog}/bundle/{bundleId}/post/{postId}, from the web client
     */
    async removePost(blogName: string, bundleId: string, postId: string): Promise<true> {
        await this.core.request("DELETE", apiPath`/v1/blog/${blogName}/bundle/${bundleId}/post/${postId}`);
        return true;
    }

    /**
     * Publish a new bundle, or the changed list of posts of a published one.
     * @experimental POST /v1/blog/{blog}/bundle/{bundleId}/publish, from the web client
     */
    async publish(blogName: string, bundleId: string): Promise<true> {
        await this.core.request("POST", apiPath`/v1/blog/${blogName}/bundle/${bundleId}/publish`);
        return true;
    }

    /**
     * Drop unpublished changes to the list of posts. The editor does it every time it opens a bundle.
     * @experimental POST /v1/blog/{blog}/bundle/{bundleId}/reset_draft, from the web client
     */
    async resetDraft(blogName: string, bundleId: string): Promise<true> {
        await this.core.request("POST", apiPath`/v1/blog/${blogName}/bundle/${bundleId}/reset_draft`);
        return true;
    }

    /**
     * Delete a bundle. Its posts stay.
     * @experimental DELETE /v1/blog/{blog}/bundle/{bundleId}, from the web client
     */
    async delete(blogName: string, bundleId: string): Promise<true> {
        await this.core.request("DELETE", apiPath`/v1/blog/${blogName}/bundle/${bundleId}`);
        return true;
    }
}
