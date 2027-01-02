/* resources/bundles.ts: bundles of a blog, read-only. */
import { BaseResource, apiPath } from "../http";
import { Bundle, BundlePostsResponse } from "../types/bundle";
import { listBody, listItems } from "../types/list";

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
        if (!json?.data?.bundle) throw new TypeError("Unexpected Boosty response: no bundle");
        return new Bundle(json.data.bundle);
    }

    /**
     * Posts of a bundle.
     * @verified GET /v1/blog/{blog}/bundle/{bundleId}/post/ (live 200)
     */
    async posts(
        blogName: string,
        bundleId: string,
        options: { limit?: number; offset?: number; commentsLimit?: number; replyLimit?: number } = {}
    ): Promise<BundlePostsResponse> {
        const json = await this.core.request("GET", apiPath`/v1/blog/${blogName}/bundle/${bundleId}/post/`, {
            params: {
                full_data: true,
                limit: options.limit,
                offset: options.offset,
                comments_limit: options.commentsLimit,
                reply_limit: options.replyLimit,
            },
        });
        return new BundlePostsResponse(listBody(json, "data", "bundleItems"));
    }
}
