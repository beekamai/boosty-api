/* resources/streams.ts: the stream of a blog and its chat, enough for a moderator bot. */
/* Starting a stream and its stream key are left out: that is what the studio page is for. */
import { BaseResource, apiPath } from "../http";
import { objectBody, sparseListBody } from "../types/list";
import { Stream, StreamChatResponse } from "../types/stream";

export class StreamsResource extends BaseResource {
    /**
     * The stream of a blog, or null if there is none.
     * @verified GET /v1/blog/{blog}/video_stream (live 204 for a blog without a stream)
     */
    async current(blogName: string): Promise<Stream | null> {
        const json = await this.core.request("GET", apiPath`/v1/blog/${blogName}/video_stream`);
        return json && Object.keys(json).length ? new Stream(json) : null;
    }

    /**
     * The latest chat messages.
     * @experimental GET /v1/blog/{blog}/video_stream/chat (live 404 without a stream)
     */
    async chat(blogName: string, options: { limit?: number; offset?: number | string } = {}): Promise<StreamChatResponse> {
        const json = await this.core.request("GET", apiPath`/v1/blog/${blogName}/video_stream/chat`, {
            params: { limit: options.limit ?? 10, offset: options.offset },
        });
        return new StreamChatResponse(sparseListBody(json, "data"));
    }

    /**
     * Write to the chat.
     * @param data content blocks, the same as in a message.
     * @experimental POST /v1/blog/{blog}/video_stream/chat, form `data`, from the web client
     */
    async sendChatMessage(blogName: string, data: unknown[]): Promise<true> {
        await this.core.request("POST", apiPath`/v1/blog/${blogName}/video_stream/chat`, { form: { data: JSON.stringify(data) } });
        return true;
    }

    /**
     * Delete a chat message.
     * @experimental DELETE /v1/blog/{blog}/video_stream/chat/{messageId}, from the web client
     */
    async deleteChatMessage(blogName: string, messageId: number | string): Promise<true> {
        await this.core.request("DELETE", apiPath`/v1/blog/${blogName}/video_stream/chat/${messageId}`);
        return true;
    }

    /**
     * Ban a user in the chat.
     * @param options.seconds for this long; "stream" until the stream ends; "forever" also deletes their messages,
     *   like the web client does.
     * @experimental POST /v1/blog/{blog}/video_stream/ban, from the web client
     */
    async ban(blogName: string, userId: number, duration: number | "stream" | "forever"): Promise<true> {
        const forever = duration === "forever";
        if (typeof duration === "number" && !(duration > 0)) throw new TypeError("Invalid duration: pass seconds, \"stream\" or \"forever\"");
        await this.core.request("POST", apiPath`/v1/blog/${blogName}/video_stream/ban`, {
            form: {
                user_id: userId,
                period: typeof duration === "number" ? duration : undefined,
                by_stream: duration === "stream",
                is_permanent: forever,
                clean_messages: forever || undefined,
            },
        });
        return true;
    }

    /**
     * Lift a ban.
     * @param options.untilStreamEnd the ban was given with "stream".
     * @experimental DELETE /v1/blog/{blog}/video_stream/ban?user_id=&by_stream=, from the web client
     */
    async unban(blogName: string, userId: number, options: { untilStreamEnd?: boolean } = {}): Promise<true> {
        await this.core.request("DELETE", apiPath`/v1/blog/${blogName}/video_stream/ban`, {
            params: { user_id: userId, by_stream: options.untilStreamEnd ?? false },
        });
        return true;
    }

    /**
     * Words the chat refuses.
     * @verified GET /v1/blog/{blog}/video_stream/chat/stop_word (live 200 on the owner's blog; the list was empty)
     */
    async stopWords(blogName: string, options: { limit?: number; offset?: number | string } = {}): Promise<Record<string, any>> {
        const json = await this.core.request("GET", apiPath`/v1/blog/${blogName}/video_stream/chat/stop_word`, {
            params: { limit: options.limit, offset: options.offset },
        });
        return objectBody(json);
    }

    /** @experimental POST /v1/blog/{blog}/video_stream/chat/stop_word, form `word`, from the web client */
    async addStopWord(blogName: string, word: string): Promise<true> {
        await this.core.request("POST", apiPath`/v1/blog/${blogName}/video_stream/chat/stop_word`, { form: { word } });
        return true;
    }

    /** @experimental DELETE /v1/blog/{blog}/video_stream/chat/stop_word?word=, from the web client */
    async removeStopWord(blogName: string, word: string): Promise<true> {
        await this.core.request("DELETE", apiPath`/v1/blog/${blogName}/video_stream/chat/stop_word`, { params: { word } });
        return true;
    }

    /**
     * Moderators of the chat.
     * @verified GET /v1/blog/{blog}/video_stream/moderator (live 200 on the owner's blog; the list was empty)
     */
    async moderators(blogName: string, options: { limit?: number; offset?: number | string } = {}): Promise<Record<string, any>> {
        const json = await this.core.request("GET", apiPath`/v1/blog/${blogName}/video_stream/moderator`, {
            params: { limit: options.limit, offset: options.offset },
        });
        return objectBody(json);
    }

    /** @experimental POST /v1/blog/{blog}/video_stream/moderator, form `user_id`, from the web client */
    async addModerator(blogName: string, userId: number): Promise<true> {
        await this.core.request("POST", apiPath`/v1/blog/${blogName}/video_stream/moderator`, { form: { user_id: userId } });
        return true;
    }

    /** @experimental DELETE /v1/blog/{blog}/video_stream/moderator/{userId}, from the web client */
    async removeModerator(blogName: string, userId: number): Promise<true> {
        await this.core.request("DELETE", apiPath`/v1/blog/${blogName}/video_stream/moderator/${userId}`);
        return true;
    }
}
