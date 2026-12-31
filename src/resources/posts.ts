/* resources/posts.ts — blog posts (CRUD) and deferred access. */
/* Statuses: list/get/comments — @verified (present in the barsikus007/boosty reference). */
/*           create/update/delete/deferred_access — @verified by paths, write body @experimental. */
import { BaseResource, apiPath } from "../http";
import { Post, PostsResponse, type EditedPost, type NewPost } from "../types/post";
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
    onlyAllowed?: boolean;
    order?: string;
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
        return new PostsResponse(json);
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
        return new Post(json);
    }

    /**
     * Create a post.
     * @verified path POST /v1/blog/{blog}/post/
     * @experimental body format (form + JSON fields data/teaser_data) — verify on live traffic.
     */
    async create(blogName: string, newPost: NewPost): Promise<Post> {
        const json = await this.core.request("POST", apiPath`/v1/blog/${blogName}/post/`, {
            form: this.buildPostForm(newPost, true),
        });
        return new Post(json);
    }

    /**
     * Update a post. Send the full editor state for PUT. Explicit empty arrays clear body or teaser.
     * @verified path PUT /v1/blog/{blog}/post/{postId}
     * @experimental body format — see create().
     */
    async update(blogName: string, postId: string, editedPost: EditedPost): Promise<Post> {
        const json = await this.core.request("PUT", apiPath`/v1/blog/${blogName}/post/${postId}`, {
            form: this.buildPostForm(editedPost, false),
        });
        return new Post(json);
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
     * Update the deferred access settings of a post.
     * @verified PUT /v1/blog/{blog}/post/{postId}/deferred_access
     */
    async updateDeferredAccess(
        blogName: string,
        postId: string,
        edited: EditedDeferredAccess
    ): Promise<DeferredAccess> {
        const json = await this.core.request(
            "PUT",
            apiPath`/v1/blog/${blogName}/post/${postId}/deferred_access`,
            {
                form: {
                    price: edited.price,
                    apply_time: edited.applyTime,
                    deny_comments: edited.isCommentsDenied,
                    deny_reactions: edited.reactionsDisabled,
                    is_showcase_visible: edited.isShowcaseVisible,
                    subscription_level_id: edited.subscriptionLevelId,
                },
            }
        );
        return new DeferredAccessResponse(json).data;
    }

    /** Builds the post body for a form request: complex fields are serialized into JSON strings. */
    private buildPostForm(p: EditedPost | NewPost, isNew: boolean): Record<string, unknown> {
        const form: Record<string, unknown> = {
            title: p.title,
            data: JSON.stringify(p.data ?? (isNew ? [] : undefined)),
            price: p.price,
            teaser_data: JSON.stringify(p.teaser_data ?? (isNew ? [] : undefined)),
            tags: p.tags,
            deny_comments: p.deny_comments,
            wait_video: p.wait_video,
            publish_time: p.publish_time,
            advertiser_info: p.advertiser_info,
            subscription_level_id: p.subscription_level_id,
            poll_id: p.poll_id,
            deny_reactions: p.deny_reactions,
            is_showcase_visible: p.is_showcase_visible,
            has_ai_content: p.has_ai_content,
            has_ai_content_by_moderator: p.has_ai_content_by_moderator,
            bundle_ids: p.bundle_ids,
        };
        if (isNew) form.has_chat = (p as NewPost).has_chat;
        return form;
    }
}
