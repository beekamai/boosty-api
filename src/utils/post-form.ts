/* utils/post-form.ts: request forms of posts and deferred access. */
/* Price, level and comments decide who sees a post and for how much, so a lost value is an error, never a default. */
import type { EditedDeferredAccess } from "../types/deferred-access";
import { NewPost, type EditedPost } from "../types/post";

type Fields = Record<string, any>;

function requireFields(input: Fields, fields: string[]): void {
    const missing = fields.filter((field) => input[field] === undefined || input[field] === null);
    if (missing.length) throw new TypeError(`Missing ${missing.join(", ")}: state it explicitly, there are no defaults`);
}

/** Catches `NaN` and `""`, which would go out as a price or a date. Fields that are not given are skipped. */
export function requireNumbers(input: Fields, fields: string[]): void {
    for (const field of fields) {
        const value = input[field] ?? 0;
        if (String(value).trim() === "" || !Number.isFinite(Number(value))) throw new TypeError(`Invalid ${field}: expected a number`);
    }
}

/** Models accept any key, so a level under a wrong name compiles and would be dropped in silence. */
function refuseKeys(input: Fields, keys: string[], correct: string): void {
    const wrong = keys.find((key) => key in input);
    if (wrong) throw new TypeError(`Unexpected ${wrong}: the level goes into ${correct}`);
}

/** `null` stands for "no level" and is not sent, like in the web client. Anything else has to be an id. */
function levelId(value: unknown, field: string): unknown {
    if (value === null) return undefined;
    if (!Number.isSafeInteger(Number(value)) || Number(value) <= 0) {
        throw new TypeError(`Invalid ${field}: pass the level id, or null for no level`);
    }
    return value;
}

/** Form of `posts.create`. Without the `subscription_level_id` key the post has no level. */
export function newPostForm(post: NewPost): Fields {
    requireFields(post, ["title", "price"]);
    const level = "subscription_level_id" in post ? post.subscription_level_id : null;

    return {
        ...editorFields(post, level),
        data: blocksJson(post.data ?? []),
        teaser_data: blocksJson(post.teaser_data ?? []),
        has_chat: post.has_chat,
    };
}

/** Form of `posts.update` and `posts.saveDraft`. Content left out is not sent, an explicit `[]` clears it. */
export function editedPostForm(post: EditedPost): Fields {
    if (post instanceof NewPost) throw new TypeError("NewPost fills in a price and open comments: use EditedPost for an existing post");
    requireFields(post, ["title", "price", "tags", "deny_comments"]);
    return editorFields(post, post.subscription_level_id);
}

const NO_ID = "00000000-0000-0000-0000-000000000000";

/** Blocks as the web client sends them: a broken attachment is read as `isInvalid` and written as `is_invalid`. */
function blocksJson(blocks: Fields[]): string {
    return JSON.stringify(blocks.map(({ error, isInvalid, ...block }) => (isInvalid === true ? { ...block, id: block.id || NO_ID, is_invalid: true } : block)));
}

function editorFields(post: EditedPost, level: unknown): Fields {
    requireNumbers(post, ["price", "publish_time"]);
    refuseKeys(post, ["subscriptionLevel", "subscriptionLevelId"], "subscription_level_id");
    if (post.tags != null && typeof post.tags !== "string") throw new TypeError("Invalid tags: expected titles joined with commas");

    return {
        title: post.title,
        data: post.data && blocksJson(post.data),
        price: post.price,
        teaser_data: post.teaser_data && blocksJson(post.teaser_data),
        tags: post.tags,
        deny_comments: post.deny_comments,
        wait_video: post.wait_video,
        publish_time: post.publish_time,
        advertiser_info: post.advertiser_info,
        subscription_level_id: levelId(level, "subscription_level_id"),
        poll_id: post.poll_id,
        deny_reactions: post.deny_reactions,
        is_showcase_visible: post.is_showcase_visible,
        has_ai_content: post.has_ai_content,
        has_ai_content_by_moderator: post.has_ai_content_by_moderator,
        bundle_ids: post.bundle_ids,
    };
}

/** Deferred access fields, the same for a published post and a draft. */
export function deferredAccessForm(edited: EditedDeferredAccess): Fields {
    requireFields(edited, ["price", "applyTime", "isCommentsDenied"]);
    requireNumbers(edited, ["price", "applyTime"]);
    refuseKeys(edited, ["subscription_level_id"], "subscriptionLevelId");

    /* Settings read from the API carry the level as an object. */
    const { subscriptionLevel } = edited;
    const level = "subscriptionLevelId" in edited ? edited.subscriptionLevelId : subscriptionLevel && (subscriptionLevel.id ?? undefined);

    return {
        price: edited.price,
        apply_time: edited.applyTime,
        deny_comments: edited.isCommentsDenied,
        deny_reactions: edited.reactionsDisabled,
        is_showcase_visible: edited.isShowcaseVisible,
        subscription_level_id: levelId(level, "subscriptionLevelId"),
    };
}
