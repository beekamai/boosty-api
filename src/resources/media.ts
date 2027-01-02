/* resources/media.ts — blog media feed (photo/video/audio). */
import { BaseResource, apiPath, commaList } from "../http";
import { listBody, objectBody } from "../types/list";
import { MediaCounters, MediaPostsResponse } from "../types/media";

/**
 * Media type filter. Verified on the live API: all | image | video | audio are accepted,
 * the content type names (ok_video, audio_file) respond 400 invalid_param. limit_by is required.
 */
export type MediaType = "all" | "image" | "video" | "audio";

export interface MediaListOptions {
    type?: MediaType;
    limit?: number;
    offset?: string;
    /** Only the media you have access to. */
    onlyAllowed?: boolean;
    levelId?: number;
    /** Unix time, seconds. */
    fromTs?: number;
    /** Unix time, seconds. */
    toTs?: number;
    tagIds?: number[];
}

/** An uploaded file, ready for a content block: `{ type: "image", id, url }`. */
export interface UploadedFile {
    id: string;
    url?: string;
}

/** The part size of the web client. */
const PART_BYTES = 5 * 1024 * 1024;
/** One part may take a while on a slow line. */
const PART_TIMEOUT_MS = 10 * 60_000;

export class MediaResource extends BaseResource {
    /**
     * Blog media feed (media aggregated from posts).
     * @verified GET /v1/blog/{blog}/media_album/?type=...&limit_by=media
     *   Empirically: the `type` (all|image|video|audio) and `limit_by=media` parameters are required,
     *   otherwise the API responds 400 invalid_param. The media_post/media_posts paths do not exist (404).
     */
    async list(
        blogName: string,
        options: MediaListOptions = {}
    ): Promise<MediaPostsResponse> {
        const json = await this.core.request("GET", apiPath`/v1/blog/${blogName}/media_album/`, {
            params: {
                type: options.type ?? "all",
                limit_by: "media",
                limit: options.limit,
                offset: options.offset,
                only_allowed: options.onlyAllowed,
                subscription_level: options.levelId,
                from_ts: options.fromTs,
                to_ts: options.toTs,
                tags_ids: commaList(options.tagIds),
            },
        });
        return new MediaPostsResponse(listBody(json, "data", "mediaPosts"));
    }

    /**
     * How many images, videos and audio files the blog has.
     * @verified GET /v1/blog/{blog}/media_album/counters/ (live 200)
     */
    async counters(blogName: string, options: { onlyAllowed?: boolean } = {}): Promise<MediaCounters> {
        const json = await this.core.request("GET", apiPath`/v1/blog/${blogName}/media_album/counters/`, {
            params: { only_allowed: options.onlyAllowed ?? false },
        });
        return new MediaCounters(objectBody(objectBody(objectBody(json).data).mediaCounters));
    }

    /**
     * Upload a file for a post, a message or a cover. Needs authorization.
     * @experimental POST https://upload.boosty.to/{type}, /upload/{id} part by part, /upload/{id}/complete, from the web client
     */
    async upload(file: Blob, type: "image" | "audio" | "file" | "cover" | "avatar", options: { blogName?: string } = {}): Promise<UploadedFile> {
        if (!file.size) throw new TypeError("The file is empty");

        const started = await this.core.request("POST", apiPath`/${type}`, {
            upload: true,
            json: {},
            headers: options.blogName === undefined ? undefined : { "X-Blog": options.blogName },
        });
        const id = started?.fileId;
        if (typeof id !== "string" || !id) throw new TypeError("Unexpected Boosty response: no fileId for the upload");

        for (let part = 0; part * PART_BYTES < file.size; part++) {
            await this.core.request("POST", apiPath`/upload/${id}`, {
                upload: true,
                body: file.slice(part * PART_BYTES, (part + 1) * PART_BYTES),
                headers: { "X-PartNumber": String(part + 1) },
                signal: AbortSignal.timeout(PART_TIMEOUT_MS),
            });
        }
        await this.core.request("POST", apiPath`/upload/${id}/complete`, { upload: true });
        return { id, url: started.url };
    }
}
