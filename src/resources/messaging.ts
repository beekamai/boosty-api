/* resources/messaging.ts — dialogs, messages, notifications. */
import { BaseResource, apiPath, commaList } from "../http";
import { BroadcastAudienceResponse, Dialog, DialogsResponse, DialogWithUser, MessagesResponse, type BroadcastAudience } from "../types/messaging";
import type { ContentBlock } from "../utils/message";
import { listBody, objectBody } from "../types/list";
import { NotificationsResponse } from "../types/notification";

export interface DialogsOptions {
    limit?: number;
    offset?: number | string;
    sortBy?: "date" | "name" | "unread";
    sortOrder?: "asc" | "desc";
    /** Part of the name to search for, at least 3 characters: shorter answers 400. */
    query?: string;
    /** People of these subscription levels only. */
    levelIds?: number[];
    withSubscribers?: boolean;
    withSubscriptions?: boolean;
}

export class MessagingResource extends BaseResource {
    /**
     * List of the current user's dialogs.
     * @verified GET /v1/dialog/ (responds 401 anonymously — the path exists).
     */
    async dialogs(options: DialogsOptions = {}): Promise<DialogsResponse> {
        const json = await this.core.request("GET", `/v1/dialog/`, {
            params: {
                limit: options.limit,
                offset: options.offset,
                sort_by: options.sortBy,
                sort_order: options.sortOrder,
                chunk: options.query,
                level_ids: commaList(options.levelIds),
                with_subscribers: options.withSubscribers,
                with_subscriptions: options.withSubscriptions,
            },
        });
        return new DialogsResponse(listBody(json, "data"));
    }

    /**
     * Probe a conversation with a user: does it already exist, and are we allowed to write first?
     * Check `relation.canWrite` before creating anything — closed DMs and blacklists are common.
     * @verified GET /v1/dialog?user_id=<id> — note: NO trailing slash, and it answers 201, not 200.
     */
    async dialogWithUser(userId: number | string): Promise<DialogWithUser> {
        const json = await this.core.request("GET", `/v1/dialog`, { params: { user_id: userId } });
        return new DialogWithUser(objectBody(json));
    }

    /**
     * Create a conversation with a user, so that the blogger can write first.
     * Boosty does not open conversations on subscription — without this call there is no dialog id
     * to send a message to. Returns the created dialog.
     * @verified POST /v1/dialog/ (WITH trailing slash), form `user_id=<id>` → 201 with the dialog.
     */
    async createDialog(userId: number | string): Promise<Dialog> {
        const json = await this.core.request("POST", `/v1/dialog/`, { form: { user_id: userId } });
        return new Dialog(json ?? {});
    }

    /**
     * Messages of a dialog, from the oldest on. `reverse: true` starts from the newest and goes back.
     * For the next page pass `extra.offset` with the same `reverse`, until `extra.isLast`.
     * @verified GET /v1/dialog/{dialogId}/message/ (confirmed by a live 200 response).
     */
    async messages(
        dialogId: number | string,
        options: { limit?: number; offset?: number | string; reverse?: boolean } = {}
    ): Promise<MessagesResponse> {
        /* Boosty reads `reverse` without an offset as "before the first message" and sends an empty page. */
        const offset = options.offset ?? (options.reverse ? Number.MAX_SAFE_INTEGER : undefined);
        const json = await this.core.request("GET", apiPath`/v1/dialog/${dialogId}/message/`, {
            params: { limit: options.limit, offset, reverse: options.reverse },
        });
        return new MessagesResponse(listBody(json, "data"));
    }

    /**
     * Send a message to a dialog.
     * @verified POST /v1/dialog/{dialogId}/message (WITHOUT trailing slash — with the slash it's 405).
     *   form-urlencoded body: data = JSON of an array of blocks (text/link/...). Confirmed by a live 200.
     */
    async sendMessage(dialogId: number | string, data: unknown[]): Promise<unknown> {
        return this.core.request("POST", apiPath`/v1/dialog/${dialogId}/message`, {
            form: { data: JSON.stringify(data) },
        });
    }

    /**
     * The current user's notification feed (the bell in the web client). Takes no paging parameters.
     * @verified GET /v1/notification/standalone/event/ (confirmed by a live 200 response).
     */
    async notifications(): Promise<NotificationsResponse> {
        const json = await this.core.request("GET", `/v1/notification/standalone/event/`);
        const data = objectBody(objectBody(json).data);
        if (Object.keys(data).length && !data.notificationStandalone) throw new TypeError("Unexpected Boosty response: no notifications");
        return new NotificationsResponse(json);
    }

    /**
     * Mark notifications as read. Returns the feed with updated counters. An empty list sends nothing:
     * the server answers 200 to an empty `event_id` too, and what it does then is unknown.
     * @verified PUT /v1/notification/standalone/read/, form `event_id=1,2` (web client format): an unread
     *   event flipped to `isRead: true` live, a non-numeric id answers 400 invalid_param.
     */
    async markNotificationsRead(eventIds: number[]): Promise<NotificationsResponse> {
        if (eventIds.length === 0) return this.notifications();
        const json = await this.core.request("PUT", `/v1/notification/standalone/read/`, {
            form: { event_id: eventIds.join(",") },
        });
        return new NotificationsResponse(json);
    }

    /**
     * Delete one notification.
     * @experimental DELETE /v1/notification/standalone/event/{eventId} — taken from the web client.
     */
    async deleteNotification(eventId: number): Promise<true> {
        await this.core.request("DELETE", apiPath`/v1/notification/standalone/event/${eventId}`);
        return true;
    }

    /**
     * Delete several notifications at once. An empty list sends nothing: what the server does with an empty
     * `event_id` is unknown, and the web client never sends one.
     * @experimental DELETE /v1/notification/standalone/event/, form `event_id=1,2` — taken from the web client.
     */
    async deleteNotifications(eventIds: number[]): Promise<NotificationsResponse> {
        if (eventIds.length === 0) return this.notifications();
        const json = await this.core.request("DELETE", `/v1/notification/standalone/event/`, {
            form: { event_id: eventIds.join(",") },
        });
        return new NotificationsResponse(json);
    }

    /**
     * One dialog by its id.
     * @verified GET /v1/dialog/{dialogId} (live 200)
     */
    async dialog(dialogId: number | string): Promise<Dialog> {
        return new Dialog(objectBody(await this.core.request("GET", apiPath`/v1/dialog/${dialogId}`)));
    }

    /**
     * Delete messages of a dialog.
     * @param options.forAll also for the other side; by default only for you.
     * @experimental DELETE /v1/dialog/{dialogId}/message?message_ids=1,2&for_all=, from the web client
     */
    async deleteMessages(dialogId: number | string, messageIds: number[], options: { forAll?: boolean } = {}): Promise<true> {
        if (messageIds.length === 0) return true;
        await this.core.request("DELETE", apiPath`/v1/dialog/${dialogId}/message`, {
            params: { message_ids: commaList(messageIds), for_all: options.forAll ?? false },
        });
        return true;
    }

    /**
     * Mark one message as read.
     * @experimental POST /v1/dialog/message/{messageId}/read, from the web client
     */
    async markMessageRead(messageId: number): Promise<true> {
        await this.core.request("POST", apiPath`/v1/dialog/message/${messageId}/read`);
        return true;
    }

    /**
     * Who would get a mass message: run it before `broadcast`.
     * @experimental POST /v1/dialog/blog/{blog}/broadcast/contact/, from the web client (it only reads)
     */
    async broadcastAudience(
        blogName: string,
        audience: BroadcastAudience = {},
        options: { limit?: number; offset?: number } = {}
    ): Promise<BroadcastAudienceResponse> {
        const json = await this.core.request("POST", apiPath`/v1/dialog/blog/${blogName}/broadcast/contact/`, {
            params: { limit: options.limit ?? 100, offset: options.offset ?? 0 },
            form: audienceForm(audience),
        });
        return new BroadcastAudienceResponse(objectBody(json));
    }

    /**
     * Send one message to many people. It cannot be taken back.
     * @experimental POST /v1/dialog/blog/{blog}/broadcast/message/, from the web client
     * @throws TypeError before anything is sent, unless the audience is clear: some filter, or `all: true` alone for
     *   everyone. An empty `levelIds` or `userIds` is refused too: it would quietly widen the circle.
     */
    async broadcast(
        blogName: string,
        data: ContentBlock[],
        audience: BroadcastAudience & { all?: boolean; userIds?: number[]; excludeUserIds?: number[] },
        options: { price?: number; teaser?: ContentBlock[]; notifyByEmail?: boolean } = {}
    ): Promise<unknown> {
        const { all, userIds, excludeUserIds, ...filter } = audience ?? {};
        requireNotEmpty("userIds", userIds);
        const form = audienceForm(filter);
        const narrowed = userIds !== undefined || Object.values(form).some((value) => value !== undefined);
        if (all === true && narrowed) throw new TypeError("all: true goes alone: with a filter it is unclear who should get the message");
        if (all !== true && !narrowed) {
            throw new TypeError("State who gets the message: levelIds, userIds or another filter, or all: true for everyone");
        }
        return this.core.request("POST", apiPath`/v1/dialog/blog/${blogName}/broadcast/message/`, {
            form: {
                ...form,
                all_subscribers: all === true,
                fixed_subscriber_ids: commaList(userIds),
                exclude_subscriber_ids: commaList(excludeUserIds),
                price: options.price,
                notify_users_by_email: options.notifyByEmail ?? false,
                data: JSON.stringify(data),
                teaser_data: options.teaser && JSON.stringify(options.teaser),
            },
        });
    }
}

function requireNotEmpty(name: string, ids: number[] | undefined): void {
    if (ids?.length === 0) throw new TypeError(`${name} is empty: name somebody or leave it out`);
}

function audienceForm(audience: BroadcastAudience): Record<string, unknown> {
    requireNotEmpty("levelIds", audience.levelIds);
    return {
        subscription_level_ids: commaList(audience.levelIds),
        subscription_months_duration_from: audience.monthsFrom,
        subscription_months_duration_to: audience.monthsTo,
        money_spent_from: audience.spentFrom,
        money_spent_to: audience.spentTo,
        // false is "no filter" in the web client, not "people who stayed"
        paid_subscription_canceled: audience.cancelled || undefined,
    };
}
