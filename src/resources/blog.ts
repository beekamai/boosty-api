/* resources/blog.ts — blog: profile, subscribers, subscription levels, blacklist. */
import { BaseResource, apiPath, commaList } from "../http";
import { BlogProfile, BlogTag } from "../types/blog";
import { SubscriberProfile, SubscribersResponse } from "../types/subscriber";
import { SubscriptionLevel, SubscriptionLevelsResponse } from "../types/subscription";
import { Poll, UnsubscribeAnswersResponse, VotersResponse } from "../types/poll";
import { BlacklistResponse } from "../types/blacklist";
import { listBody, listItems, objectBody, sparseListBody } from "../types/list";
import type { ReactionName } from "../types/reactions";
import type { ContentBlock } from "../utils/message";

export interface SubscribersOptions {
    sortBy?: "on_time" | "payments" | (string & {});
    /** "gt" newest or largest first, "lt" the other way round. */
    order?: "gt" | "lt" | (string & {});
    limit?: number;
    offset?: number | string;
    /** The web client picks paying subscribers with `["active"]`. */
    status?: ("active" | "inactive" | "paused")[];
    levelIds?: number[];
    userIds?: number[];
    /** @deprecated The web client does not send it here, and live it changed nothing. Use `status`. */
    withFollowers?: boolean;
}

export class BlogResource extends BaseResource {
    /**
     * Blog profile.
     * @verified GET /v1/blog/{blog} (confirmed by a live 200 response).
     */
    async profile(blogName: string): Promise<BlogProfile> {
        const json = await this.core.request("GET", apiPath`/v1/blog/${blogName}`);
        return new BlogProfile(objectBody(json));
    }

    /**
     * Blog subscribers (requires blog owner permissions).
     * @verified GET /v1/blog/{blog}/subscribers (used in the original demo)
     */
    async subscribers(blogName: string, options: SubscribersOptions = {}): Promise<SubscribersResponse> {
        const json = await this.core.request("GET", apiPath`/v1/blog/${blogName}/subscribers`, {
            params: {
                sort_by: options.sortBy,
                order: options.order,
                limit: options.limit,
                offset: options.offset,
                status: commaList(options.status),
                level_ids: commaList(options.levelIds),
                user_ids: commaList(options.userIds),
                with_follow: options.withFollowers,
            },
        });
        return new SubscribersResponse(listBody(json, "data"));
    }

    /**
     * Blog subscription levels.
     * @verified GET /v1/blog/{blog}/subscription_level/ (confirmed by a live 200 response).
     */
    async subscriptionLevels(
        blogName: string,
        options: { showFreeLevel?: boolean; showDeleted?: boolean } = {}
    ): Promise<SubscriptionLevelsResponse> {
        const json = await this.core.request("GET", apiPath`/v1/blog/${blogName}/subscription_level/`, {
            params: { show_free_level: options.showFreeLevel, show_deleted: options.showDeleted },
        });
        return new SubscriptionLevelsResponse(listBody(json, "data"));
    }

    /**
     * One subscription level with its details.
     * @verified GET /v1/blog/{blog}/subscription/level/{levelId} (live 200 on the owner's blog;
     *   withContentCounters adds `count.content` per content type)
     */
    async subscriptionLevel(
        blogName: string,
        levelId: number | string,
        options: { withContentCounters?: boolean } = {}
    ): Promise<SubscriptionLevel> {
        const json = await this.core.request("GET", apiPath`/v1/blog/${blogName}/subscription/level/${levelId}`, {
            params: { with_content_counters: options.withContentCounters },
        });
        return new SubscriptionLevel(objectBody(json));
    }

    /**
     * A poll of the blog.
     * @verified GET /v1/blog/{blog}/poll/{pollId} (live 200 on a public blog)
     */
    async poll(blogName: string, pollId: number | string, options: { votersLimit?: number } = {}): Promise<Poll> {
        const json = await this.core.request("GET", apiPath`/v1/blog/${blogName}/poll/${pollId}`, {
            params: { voters_limit: options.votersLimit },
        });
        return new Poll(objectBody(objectBody(objectBody(json).data).poll));
    }

    /**
     * Voters of one poll option. Needs the blog owner's rights.
     * @experimental GET /v1/blog/{blog}/poll/{pollId}/vote/ (live 403 on somebody else's blog: the path exists)
     */
    async pollVoters(
        blogName: string,
        pollId: number | string,
        options: { option?: number; limit?: number; offset?: number } = {}
    ): Promise<VotersResponse> {
        const json = await this.core.request("GET", apiPath`/v1/blog/${blogName}/poll/${pollId}/vote/`, {
            params: { option: options.option, limit: options.limit, offset: options.offset },
        });
        return new VotersResponse(sparseListBody(json, "data", "voters"));
    }

    /**
     * Answers to the "why did you unsubscribe" survey (blog owner only).
     * @verified GET /v1/blog/{blog}/unsubscribe_reasons/ (live 200 on the owner's blog; no param is required)
     */
    async unsubscribeReasons(
        blogName: string,
        options: {
            limit?: number;
            offset?: number | string;
            /** Not the same words as in `subscribers`: "on_time" answers 400 here. */
            sortBy?: "time" | "payments" | (string & {});
            order?: "gt" | "lt" | (string & {});
            levelIds?: number[];
            answers?: number[];
            from?: number;
            to?: number;
        } = {}
    ): Promise<UnsubscribeAnswersResponse> {
        const json = await this.core.request("GET", apiPath`/v1/blog/${blogName}/unsubscribe_reasons/`, {
            params: {
                limit: options.limit,
                offset: options.offset,
                sort_by: options.sortBy,
                order: options.order,
                level_ids: commaList(options.levelIds),
                answers: commaList(options.answers),
                from: options.from,
                to: options.to,
            },
        });
        return new UnsubscribeAnswersResponse(sparseListBody(json, "data", "unsubscribeAnswers"));
    }

    /**
     * Users in the blog blacklist.
     * @verified GET /v1/blacklist/?blog_url={blog}
     */
    async blacklist(blogName: string): Promise<BlacklistResponse> {
        const json = await this.core.request("GET", `/v1/blacklist/`, {
            params: { blog_url: blogName },
        });
        return new BlacklistResponse(listBody(json, "data"));
    }

    /**
     * Block a user: they can no longer comment in the blog or write to you.
     * @experimental PUT /v1/blacklist/{userId}, form `blog_url`, from the web client
     */
    async addToBlacklist(blogName: string, userId: number): Promise<true> {
        await this.core.request("PUT", apiPath`/v1/blacklist/${userId}`, { form: { blog_url: blogName } });
        return true;
    }

    /**
     * Unblock a user.
     * @experimental DELETE /v1/blacklist/{userId}?blog_url={blog}, from the web client
     */
    async removeFromBlacklist(blogName: string, userId: number): Promise<true> {
        await this.core.request("DELETE", apiPath`/v1/blacklist/${userId}`, { params: { blog_url: blogName } });
        return true;
    }

    /**
     * Tags of the blog's posts. Their ids go into `posts.list({ tagsIds })`.
     * @verified GET /v1/blog/{blog}/post/tag/ (live 200)
     */
    async tags(blogName: string): Promise<BlogTag[]> {
        const json = await this.core.request("GET", apiPath`/v1/blog/${blogName}/post/tag/`);
        return listItems(listBody(json, "data").data, BlogTag);
    }

    /**
     * What you see about one subscriber, your note included.
     * @verified GET /v1/blog/{blog}/subscriber/{userId}/profile (live 200 on the owner's blog)
     */
    async subscriberProfile(blogName: string, userId: number): Promise<SubscriberProfile> {
        const json = await this.core.request("GET", apiPath`/v1/blog/${blogName}/subscriber/${userId}/profile`);
        return new SubscriberProfile(objectBody(objectBody(objectBody(json).data).profile));
    }

    /**
     * Replace your private note about a subscriber.
     * @experimental POST /v1/blog/{blog}/subscriber/{userId}/profile/note/, form `note`, from the web client
     */
    async setSubscriberNote(blogName: string, userId: number, note: string): Promise<true> {
        await this.core.request("POST", apiPath`/v1/blog/${blogName}/subscriber/${userId}/profile/note/`, { form: { note } });
        return true;
    }

    /**
     * Change the title and the description of your blog. They are saved together, so pass both.
     * @experimental PUT /v1/blog/{blog}, form `title`, `data`, `has_adult_content`, from the web client
     * @throws TypeError without the title or the description, before anything is sent.
     */
    async update(
        blogName: string,
        blog: { title: string; description: ContentBlock[]; hasAdultContent?: boolean }
    ): Promise<BlogProfile> {
        if (typeof blog?.title !== "string" || !Array.isArray(blog.description)) {
            throw new TypeError("Missing title or description: they are saved together, and the one left out would be erased");
        }
        const json = await this.core.request("PUT", apiPath`/v1/blog/${blogName}`, {
            form: { title: blog.title, data: JSON.stringify(blog.description), has_adult_content: blog.hasAdultContent },
        });
        return new BlogProfile(json ?? {});
    }

    /**
     * Allow or forbid reactions in the blog.
     * @experimental PUT /v1/blog/{blog}/reaction/enable, form `deny_reactions`, from the web client
     */
    async setReactionsEnabled(blogName: string, enabled: boolean): Promise<true> {
        await this.core.request("PUT", apiPath`/v1/blog/${blogName}/reaction/enable`, { form: { deny_reactions: !enabled } });
        return true;
    }

    /**
     * Choose the reactions readers can pick from.
     * @experimental PUT /v1/blog/{blog}/reaction/available, form `reactions` (a JSON list), from the web client
     */
    async setReactions(blogName: string, reactions: ReactionName[]): Promise<true> {
        await this.core.request("PUT", apiPath`/v1/blog/${blogName}/reaction/available`, { form: { reactions: JSON.stringify(reactions) } });
        return true;
    }

    /**
     * Follow a blog for free.
     * @experimental POST /v1/blog/{blog}/follow, from the web client
     */
    async follow(blogName: string): Promise<true> {
        await this.core.request("POST", apiPath`/v1/blog/${blogName}/follow`);
        return true;
    }

    /**
     * Leave a blog: a paid subscription is cancelled, a free follow ends.
     * @param options.keepFollow stay as a free follower after cancelling the paid subscription.
     * @experimental POST /v1/blog/{blog}/unsubscribe, form `keep_follow`, from the web client
     */
    async unsubscribe(blogName: string, options: { keepFollow?: boolean } = {}): Promise<true> {
        await this.core.request("POST", apiPath`/v1/blog/${blogName}/unsubscribe`, { form: { keep_follow: options.keepFollow } });
        return true;
    }
}
