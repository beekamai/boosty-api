import { listItems } from "./list";
import { BaseObject } from "./base";
import { BlogUser } from "./users";
import { Content, ContentItem } from "./content";
import { CommentsResponse } from "./comment";
import { Currency, SubscriptionLevel, Tag } from "./subscription";
import { Poll } from "./poll";
import { ReactionCounter, Reactions } from "./reactions";
import { DonatorsResponse } from "./donator";
import { TeaserContent } from "./teaser";
import { Counter } from "./counters";
import { API } from "../client";
import { renderText, Entity } from "../utils/post";

export class Count extends BaseObject {
    declare likes?: number;
    declare comments?: number;
    declare reactions?: Reactions;
    declare views?: number;
}

export class React extends BaseObject {
    declare actor?: string;
}

export class Post extends BaseObject {
    declare id?: string;
    declare intId?: number;
    /** Unix time, seconds. */
    declare createdAt?: number;
    declare updatedAt?: number;
    declare publishTime?: number;
    declare isPublished?: boolean;
    declare user?: BlogUser;
    declare title?: string;
    declare data?: ContentItem[];
    declare contentCounters?: Counter[];
    declare tags?: Tag[];
    declare hasAccess?: boolean;
    declare teaser?: TeaserContent[];
    declare count?: Count;
    declare reactionCounters?: ReactionCounter[];
    declare comments?: CommentsResponse;
    declare isCommentsDenied?: boolean;
    declare isLiked?: boolean;
    declare price?: number;
    declare signedQuery?: string;
    declare subscriptionLevel?: SubscriptionLevel;
    declare poll?: Poll;
    declare advertiserInfo?: string | null;
    declare reacted?: React;
    declare isWaitingVideo?: boolean;
    declare currencyPrices?: Currency;
    declare isRecord?: boolean;
    declare donators?: DonatorsResponse;
    declare donations?: number | Record<string, any>;
    declare int_id?: number;
    declare isBlocked?: boolean;
    declare isDeleted?: boolean;
    declare showViewsCounter?: boolean;
    declare isPinned?: boolean;
    declare sortOrder?: number;
    declare reactionsDisabled?: boolean;
    /** A string in the responses seen so far; other shapes have been reported upstream. */
    declare showcaseStatus?: string | Record<string, unknown> | unknown[] | null;
    declare isShowcaseVisible?: boolean;
    declare isMarketing?: boolean;
    declare promo?: boolean | null;
    declare hasAdultContent?: boolean;
    declare currencyDonations?: Currency;
    declare bundleIds?: string[];
    declare frame?: Record<string, any> | null;

    constructor(data: Record<string, any> = {}) {
        const { text, url, ...fields } = data;
        super(fields);
        // Instantiate the nested comment list so its items become Comment models.
        if (data.comments) this.comments = new CommentsResponse(data.comments);
    }

    get url(): string {
        return `https://boosty.to/${this.user?.blogUrl ?? ""}/posts/${this.id ?? ""}`;
    }

    get text(): [string, Entity[]] {
        return renderText(this.data);
    }

    async getComments(
        boostyApi: API,
        offset?: string,
        limit?: number,
        replyLimit?: number,
        order?: string
    ): Promise<CommentsResponse> {
        return boostyApi.getPostComments(this.user?.blogUrl ?? "", this.id ?? "", { offset, limit, replyLimit, order });
    }
}

export class PostsResponseExtra extends BaseObject {
    declare isLast?: boolean;
    declare offset?: string;
}

export class PostsResponse extends BaseObject {
    declare data?: Post[];
    declare extra?: PostsResponseExtra;

    constructor(data: Record<string, any> | null = {}) {
        super(data ?? {});
        this.data = listItems(data?.data, Post);
        if (data?.extra) this.extra = new PostsResponseExtra(data.extra);
    }
}

export class EditedPost extends BaseObject {
    constructor(data: Record<string, any> = {}) {
        super({ title: "", price: 300, tags: "", deny_comments: false, wait_video: false, ...data });
    }

    declare title: string;
    declare data?: Content[];
    declare price: number;
    declare teaser_data?: TeaserContent[];
    declare tags: string;
    declare deny_comments: boolean;
    declare wait_video: boolean;
    declare publish_time?: number;
    declare advertiser_info?: string;
    declare subscription_level_id?: number;
    declare poll_id?: number;
    declare deny_reactions?: boolean;
    declare is_showcase_visible?: boolean;
    declare has_ai_content?: boolean;
    declare has_ai_content_by_moderator?: boolean;
    declare bundle_ids?: string[];
}

export class NewPost extends EditedPost {
    declare has_chat: boolean;

    constructor(data: Record<string, any> = {}) {
        super({ has_chat: false, ...data });
    }
}