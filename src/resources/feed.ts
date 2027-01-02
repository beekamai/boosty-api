/* resources/feed.ts — general feed and search. */
import { BaseResource, commaList } from "../http";
import { listBody, sparseListBody } from "../types/list";
import { PostsResponse } from "../types/post";
import { SearchBlogsResponse } from "../types/blog";

export interface FeedPostsOptions {
    limit?: number;
    offset?: string;
    /** Left out, the server returns only the posts you have access to; `false` adds the closed ones. */
    onlyAllowed?: boolean;
    /** Sent as the web client does, but on the live API it did not change the result (January 2027). */
    onlyFree?: boolean;
    onlyBought?: boolean;
    commentsLimit?: number;
    /** Unix time, seconds. */
    fromTs?: number;
    /** Unix time, seconds. */
    toTs?: number;
    tagIds?: number[];
}

export class FeedResource extends BaseResource {
    /**
     * Personal post feed (based on the user's subscriptions). Requires authorization.
     * @verified GET /v1/feed/post/ (confirmed by a live 200 response).
     *   The response has the shape `{ data: { posts, blogs, counters }, extra }` — we normalize it to PostsResponse,
     *   extracting `data.posts`. The raw `blogs`/`counters` are available via `feed.postsRaw()`.
     */
    async posts(options: FeedPostsOptions = {}): Promise<PostsResponse> {
        const json = await this.postsRaw(options);
        return new PostsResponse({ data: listBody(json, "data", "posts").data.posts, extra: json.extra });
    }

    /** Raw feed response `{ data: { posts, blogs, counters }, extra }`. @verified */
    async postsRaw(options: FeedPostsOptions = {}): Promise<any> {
        return this.core.request("GET", `/v1/feed/post/`, {
            params: {
                limit: options.limit,
                offset: options.offset,
                only_allowed: options.onlyAllowed,
                is_only_free: options.onlyFree,
                only_bought: options.onlyBought,
                comments_limit: options.commentsLimit,
                from_ts: options.fromTs,
                to_ts: options.toTs,
                tags_ids: commaList(options.tagIds),
            },
        });
    }

    /**
     * Search blogs. Requires authorization.
     * @verified GET /v1/search/blog/ — parameters verified on the live API:
     *   `search_query` and `limit` are required (responds 401 anonymously).
     */
    async searchBlogs(query: string, options: { limit?: number; offset?: string } = {}): Promise<SearchBlogsResponse> {
        const json = await this.core.request("GET", `/v1/search/blog/`, {
            params: { search_query: query, limit: options.limit ?? 10, offset: options.offset },
        });
        return new SearchBlogsResponse(sparseListBody(json, "data", "searchBlogs"));
    }
}
