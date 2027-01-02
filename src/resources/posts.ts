/* resources/posts.ts — blog posts (CRUD) and deferred access. */
/* Statuses: list/get/comments — @verified (present in the barsikus007/boosty reference). */
/*           create/update/delete/deferred_access — @verified by paths, write body @experimental. */
import { BaseResource, apiPath } from "../http";
import { Post, PostDraft, PostsResponse, type EditedPost, type NewPost } from "../types/post";
import { listBody, objectBody } from "../types/list";
import { deferredAccessForm, editedPostForm, newPostForm, requireNumbers } from "../utils/post-form";
import {
    DeferredAccess,
    DeferredAccessResponse,
    type EditedDeferredAccess,
} from "../types/deferred-access";

export interface ListPostsOptions {
    limit?: number;
    offset?: string;
    commentsLimit?: number;
    replyLimit?: number;
    /** Only the posts you have access to. */
    onlyAllowed?: boolean;
    /** By publish time; the newest come first by default. */
    order?: "asc" | "desc";
    fromTs?: number;
    toTs?: number;
    levelId?: number;
    /** Comma-separated list of tag ids. */
    tagsIds?: string;
}

export class PostsResource extends BaseResource {
    /**
     * List of blog posts.
     * @verified GET /v1/blog/{blog}/post/
     */
    async list(blogName: string, options: ListPostsOptions = {}): Promise<PostsResponse> {
        const json = await this.core.request("GET", apiPath`/v1/blog/${blogName}/post/`, {
            params: {
                limit: options.limit,
                offset: options.offset,
                comments_limit: options.commentsLimit,
                reply_limit: options.replyLimit,
                is_only_allowed: options.onlyAllowed,
                order: options.order,
                from_ts: options.fromTs,
                to_ts: options.toTs,
                level_id: options.levelId,
                tags_ids: options.tagsIds,
            },
        });
        return new PostsResponse(listBody(json, "data"));
    }

    /**
     * A single post (with comments).
     * @verified GET /v1/blog/{blog}/post/{postId}
     */
    async get(
        blogName: string,
        postId: string,
        options: { commentsLimit?: number; replyLimit?: number } = {}
    ): Promise<Post> {
        const json = await this.core.request("GET", apiPath`/v1/blog/${blogName}/post/${postId}`, {
            params: { comments_limit: options.commentsLimit, reply_limit: options.replyLimit },
        });
        return new Post(objectBody(json));
    }

    /**
     * Create a post.
     * @verified path POST /v1/blog/{blog}/post/
     * @experimental body format (form + JSON fields data/teaser_data) — verify on live traffic.
     * @throws TypeError without a title or a price, or if the level got lost on the way, before anything is sent.
     */
    async create(blogName: string, newPost: NewPost): Promise<Post> {
        const json = await this.core.request("POST", apiPath`/v1/blog/${blogName}/post/`, {
            form: newPostForm(newPost),
        });
        return new Post(json ?? {});
    }

    /**
     * Update a post. The web client always sends the full editor state, and what the server does with a missing field
     * is not verified, so build it with `EditedPost.fromPost(post, changes)`. An explicit `[]` clears the body or the teaser.
     * @verified path PUT /v1/blog/{blog}/post/{postId}
     * @experimental body format — see create().
     * @throws TypeError without title, price, tags, deny_comments or subscription_level_id (null for no level),
     *   before anything is sent.
     */
    async update(blogName: string, postId: string, editedPost: EditedPost): Promise<Post> {
        const json = await this.core.request("PUT", apiPath`/v1/blog/${blogName}/post/${postId}`, {
            form: editedPostForm(editedPost),
        });
        return new Post(json ?? {});
    }

    /**
     * Delete a post.
     * @verified DELETE /v1/blog/{blog}/post/{postId}
     */
    async delete(blogName: string, postId: string): Promise<true> {
        await this.core.request("DELETE", apiPath`/v1/blog/${blogName}/post/${postId}`);
        return true;
    }

    /**
     * Pin a post to the top of the blog.
     * @experimental PUT /v1/blog/{blog}/post/{postId}/pin, from the web client
     */
    async pin(blogName: string, postId: string): Promise<true> {
        await this.core.request("PUT", apiPath`/v1/blog/${blogName}/post/${postId}/pin`);
        return true;
    }

    /**
     * Unpin a post.
     * @experimental DELETE /v1/blog/{blog}/post/{postId}/pin, from the web client
     */
    async unpin(blogName: string, postId: string): Promise<true> {
        await this.core.request("DELETE", apiPath`/v1/blog/${blogName}/post/${postId}/pin`);
        return true;
    }

    /**
     * The blog's draft, or null if there is none.
     * @verified GET /v1/blog/{blog}/post_draft (live 200 on a blog without a draft)
     */
    async getDraft(blogName: string): Promise<PostDraft | null> {
        const json = await this.core.request("GET", apiPath`/v1/blog/${blogName}/post_draft`);
        const draft = json?.data?.postDraft;
        return draft ? new PostDraft(draft) : null;
    }

    /**
     * Save the draft. It replaces the one the blog has, so state the same fields as in `update`.
     * @experimental PUT /v1/blog/{blog}/post_draft, from the web client
     * @param options.deferredAccess settings of the deferred access, or null for none: left out, they would be lost.
     * @param options.lastUpdatedAt `updatedAt` of the draft you read: if it has changed since, Boosty answers 409.
     */
    async saveDraft(
        blogName: string,
        draft: EditedPost,
        options: { deferredAccess: EditedDeferredAccess | null; lastUpdatedAt?: number }
    ): Promise<unknown> {
        if (options?.deferredAccess === undefined) throw new TypeError("Missing deferredAccess: pass the settings, or null for none");

        return this.core.request("PUT", apiPath`/v1/blog/${blogName}/post_draft`, {
            form: {
                ...editedPostForm(draft),
                last_updated_at: options.lastUpdatedAt,
                deferred_access: options.deferredAccess && JSON.stringify(deferredAccessForm(options.deferredAccess)),
            },
        });
    }

    /**
     * Delete the draft.
     * @experimental DELETE /v1/blog/{blog}/post_draft, from the web client
     */
    async deleteDraft(blogName: string): Promise<true> {
        await this.core.request("DELETE", apiPath`/v1/blog/${blogName}/post_draft`);
        return true;
    }

    /**
     * Publish the draft as it was last saved.
     * @experimental POST /v1/blog/{blog}/post_draft/publish/, from the web client
     * @param publishTime unix time in seconds to schedule it, now by default.
     */
    async publishDraft(blogName: string, publishTime?: number): Promise<Post> {
        requireNumbers({ publishTime }, ["publishTime"]);

        const json = await this.core.request("POST", apiPath`/v1/blog/${blogName}/post_draft/publish/`, {
            form: { publish_time: publishTime },
        });
        return new Post(json?.data?.post ?? {});
    }

    /**
     * Get the deferred access settings of a post.
     * @verified GET /v1/blog/{blog}/post/{postId}/deferred_access
     */
    async getDeferredAccess(blogName: string, postId: string): Promise<DeferredAccessResponse> {
        const json = await this.core.request(
            "GET",
            apiPath`/v1/blog/${blogName}/post/${postId}/deferred_access`
        );
        return new DeferredAccessResponse(json);
    }

    /**
     * Update the deferred access settings of a post. Settings read with `getDeferredAccess` can be changed and passed back.
     * @experimental PUT /v1/blog/{blog}/post/{postId}/deferred_access, form body from the web client
     * @returns the settings as Boosty answered them, null if it answered without them: read them again then.
     * @throws TypeError without price, applyTime, isCommentsDenied or a level, before anything is sent.
     */
    async updateDeferredAccess(
        blogName: string,
        postId: string,
        edited: EditedDeferredAccess
    ): Promise<DeferredAccess | null> {
        const json = await this.core.request(
            "PUT",
            apiPath`/v1/blog/${blogName}/post/${postId}/deferred_access`,
            { form: deferredAccessForm(edited) }
        );
        return new DeferredAccessResponse(json).data;
    }

    /**
     * Remove the deferred access settings of a post.
     * @experimental DELETE /v1/blog/{blog}/post/{postId}/deferred_access, from the web client
     */
    async deleteDeferredAccess(blogName: string, postId: string): Promise<true> {
        await this.core.request("DELETE", apiPath`/v1/blog/${blogName}/post/${postId}/deferred_access`);
        return true;
    }
}
