/* resources/comments.ts — comments and replies. */
import { BaseResource, apiPath } from "../http";
import { Comment, CommentsResponse, RepliesResponse } from "../types/comment";
import { listBody } from "../types/list";
import type { ReactionName } from "../types/reactions";

/**
 * A page holds comments in the order they were written. Without `offset`, "top" gives the newest ones.
 * Go back with `order: "top"` and the `intId` of the first comment you have, go forward with `order: "bottom"`
 * and the `intId` of the last one. `extra.isLast === false` means there are older comments.
 */
export interface ListCommentsOptions {
    offset?: number | string;
    limit?: number;
    replyLimit?: number;
    order?: "top" | "bottom" | (string & {});
}

export class CommentsResource extends BaseResource {
    /**
     * List of post comments.
     * @verified GET /v1/blog/{blog}/post/{postId}/comment/
     */
    async list(blogName: string, postId: string, options: ListCommentsOptions = {}): Promise<CommentsResponse> {
        const json = await this.core.request("GET", apiPath`/v1/blog/${blogName}/post/${postId}/comment/`, {
            params: {
                offset: options.offset,
                limit: options.limit,
                reply_limit: options.replyLimit,
                order: options.order,
            },
        });
        return new CommentsResponse(listBody(json, "data"));
    }

    /**
     * List of replies to a comment.
     * @verified GET /v1/blog/{blog}/post/{postId}/comment/?parent_id={parentIntId}
     *   The comment/{commentId}/reply/ path does not exist (404).
     * @param parentIntId `intId` of the parent comment. Its uuid `id` responds 400 invalid_param.
     */
    async replies(
        blogName: string,
        postId: string,
        parentIntId: number,
        options: Omit<ListCommentsOptions, "replyLimit"> = {}
    ): Promise<RepliesResponse> {
        const json = await this.core.request(
            "GET",
            apiPath`/v1/blog/${blogName}/post/${postId}/comment/`,
            { params: { parent_id: parentIntId, offset: options.offset, limit: options.limit, order: options.order } }
        );
        return new RepliesResponse(listBody(json, "data"));
    }

    /**
     * Create a comment, or a reply if `replyId` is passed.
     * @experimental POST /v1/blog/{blog}/post/{postId}/comment/ — verify the body format on traffic.
     * @param data comment content blocks (same as a post: text/link/image/smile).
     * @param options.replyId `intId` of the comment you answer, a reply inside a thread included; `replyToId` is its older name.
     */
    async create(
        blogName: string,
        postId: string,
        data: unknown[],
        options: { replyToId?: number; replyId?: number } = {}
    ): Promise<Comment> {
        const json = await this.core.request("POST", apiPath`/v1/blog/${blogName}/post/${postId}/comment/`, {
            form: {
                data: JSON.stringify(data),
                reply_id: options.replyId ?? options.replyToId,
            },
        });
        return new Comment(json ?? {});
    }

    /**
     * Replace the content of your comment.
     * @experimental PUT /v1/blog/{blog}/post/{postId}/comment/{commentId}, from the web client
     * @param commentId uuid `id` of the comment, not its `intId`.
     */
    async update(blogName: string, postId: string, commentId: string, data: unknown[]): Promise<Comment> {
        const json = await this.core.request("PUT", apiPath`/v1/blog/${blogName}/post/${postId}/comment/${commentId}`, {
            form: { data: JSON.stringify(data) },
        });
        return new Comment(json ?? {});
    }

    /**
     * Delete a comment. `restore` brings it back.
     * @experimental DELETE /v1/blog/{blog}/post/{postId}/comment/{commentId}, from the web client
     */
    async delete(blogName: string, postId: string, commentId: string): Promise<true> {
        await this.core.request("DELETE", apiPath`/v1/blog/${blogName}/post/${postId}/comment/${commentId}`);
        return true;
    }

    /**
     * Restore a deleted comment.
     * @experimental PUT /v1/blog/{blog}/post/{postId}/comment/{commentId}/restore, from the web client
     */
    async restore(blogName: string, postId: string, commentId: string): Promise<Comment> {
        const json = await this.core.request("PUT", apiPath`/v1/blog/${blogName}/post/${postId}/comment/${commentId}/restore`);
        return new Comment(json ?? {});
    }

    /**
     * React to a comment with a reaction (see `ReactionName`).
     * @experimental POST /v1/blog/{blog}/post/{postId}/comment/{commentId}/reaction — from the web client
     * @param fromPage optional UI context the web client sends as `from_page`.
     */
    async react(
        blogName: string,
        postId: string,
        commentId: number | string,
        reaction: ReactionName,
        fromPage?: string
    ): Promise<unknown> {
        return this.core.request("POST", apiPath`/v1/blog/${blogName}/post/${postId}/comment/${commentId}/reaction`, {
            params: { from_page: fromPage },
            form: { reaction },
        });
    }

    /**
     * Remove your reaction from a comment.
     * @experimental DELETE /v1/blog/{blog}/post/{postId}/comment/{commentId}/reaction — from the web client
     */
    async removeReaction(blogName: string, postId: string, commentId: number | string, fromPage?: string): Promise<true> {
        await this.core.request("DELETE", apiPath`/v1/blog/${blogName}/post/${postId}/comment/${commentId}/reaction`, {
            params: { from_page: fromPage },
        });
        return true;
    }

    /**
     * Like a comment: the "like" reaction (comments have no like endpoint of their own in the web client).
     * @experimental POST /v1/blog/{blog}/post/{postId}/comment/{commentId}/reaction with reaction=like
     */
    async like(blogName: string, postId: string, commentId: number | string): Promise<unknown> {
        return this.react(blogName, postId, commentId, "like");
    }

    /**
     * Remove a like from a comment.
     * @experimental DELETE /v1/blog/{blog}/post/{postId}/comment/{commentId}/reaction
     */
    async unlike(blogName: string, postId: string, commentId: number | string): Promise<true> {
        return this.removeReaction(blogName, postId, commentId);
    }
}
