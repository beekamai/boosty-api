import { listItems } from "./list";
import { BaseObject } from "./base";
import { BaseUser } from "./users";
import type { ContentItem } from "./content";
import type { Currency } from "./subscription";
import type { TeaserContent } from "./teaser";

/** Conversation partner (the real Boosty response field is `chatmate`, not `user`). */
export class Chatmate extends BaseUser {
    declare isBlogger?: boolean;
    declare isOfficial?: boolean;
    /** Profile URL/identifier (often equals the userId as a string). */
    declare url?: string;
    declare currency?: string;
    declare blogCurrency?: string;
    declare hasAdultContent?: boolean;
    declare acceptedCurrencies?: string[];
}

/**
 * Permissions for a conversation with a user. `canWrite` is the one that matters before writing
 * first: not every subscriber can be messaged (closed DMs, blacklist, donation-gated inbox).
 */
export class DialogRelation extends BaseObject {
    /** Relation kind, e.g. "subscriber". */
    declare type?: string;
    /** We are allowed to write to them. */
    declare canWrite?: boolean;
    /** They are allowed to write to us. */
    declare canWriteMe?: boolean;
    /** Writing requires a donation first. */
    declare needDonation?: boolean;
    declare isBlackListed?: boolean;
    declare isChatmateBlackListed?: boolean;
    declare chatmateRequiresVerificationForPayments?: boolean;
    /** When the relation started (subscription time for subscribers). */
    declare startAt?: number;
}

/** Donation attached to a message in a conversation. */
export class DonationInfo extends BaseObject {
    declare id?: number;
    declare amount: number;
    declare bloggerId?: number;
    declare targetId?: number;
    declare type?: string;
    declare createdAt?: number;
    declare isFeePaid?: boolean;
    declare currencyAmounts?: { RUB?: number; USD?: number; [k: string]: number | undefined };
    declare user?: BaseUser & { email?: string };
}

/** Attachment counters of a message, by kind. */
export interface MessageAttachments {
    audios?: { count: number };
    files?: { count: number };
    images?: { count: number; previewUrl?: string };
    text?: { count: number };
    videos?: { count: number; previewUrl?: string };
}

/** Message in a conversation. */
export class Message extends BaseObject {
    declare id: number;
    declare dialogId?: number;
    /** Unix time, seconds. */
    declare createdAt?: number;
    declare authorId?: number;
    /** @deprecated Boosty sends only `authorId`. */
    declare author?: BaseUser;
    declare data?: ContentItem[];
    declare attachments?: MessageAttachments;
    declare isRead?: boolean;
    declare isDeleted?: boolean;
    declare isPaid?: boolean;
    declare isFeePaid?: boolean;
    declare price?: number;
    declare currencyPrices?: Currency;
    /** True while a paid message is locked for the reader. */
    declare payWall?: boolean;
    declare previewType?: string;
    declare teaser?: TeaserContent[];
    /** Present if the message is a donation. */
    declare donation?: DonationInfo;
}

export class MessagesResponseExtra extends BaseObject {
    declare isLast?: boolean;
    /** Only in the messages embedded in `DialogWithUser`. */
    declare isFirst?: boolean;
    declare offset?: number;
}

export class MessagesResponse extends BaseObject {
    declare data: Message[];
    declare extra?: MessagesResponseExtra;

    constructor(data: Record<string, any> | null = {}) {
        super(data ?? {});
        this.data = listItems(data?.data, Message);
        if (data?.extra) this.extra = new MessagesResponseExtra(data.extra);
    }
}

/** The API sends `{ data: [...], extra }` inside a dialog, not a bare array. */
function latestMessages(messages: Record<string, any>): MessagesResponse {
    return new MessagesResponse(Array.isArray(messages) ? { data: messages } : messages);
}

/** Conversation (direct messages with a blogger). */
export class Dialog extends BaseObject {
    declare id: number;
    /** @deprecated Boosty does not send it. Use `id`. */
    declare chatId?: number;
    /** Conversation partner — the real Boosty response field. */
    declare chatmate?: Chatmate;
    declare lastMessage?: Message;
    /** The latest messages, oldest first. Only from `messaging.dialog`. */
    declare messages?: MessagesResponse;
    declare unreadMsgCount?: number;
    /** @deprecated Boosty does not send it. Use `unreadMsgCount`. */
    declare unreadCount?: number;
    /** @deprecated Boosty does not send it. Use `relation.isBlackListed` of `messaging.dialog`. */
    declare isBlocked?: boolean;
    declare createdAt?: number;
    /** Permissions for this conversation. */
    declare relation?: DialogRelation;
    /** Centrifugo channel for live updates. */
    declare wsChannel?: string;
    declare signedQuery?: string;

    constructor(data: Record<string, any> = {}) {
        super(data);
        if (data.chatmate) this.chatmate = new Chatmate(data.chatmate);
        if (data.lastMessage) this.lastMessage = new Message(data.lastMessage);
        if (data.relation) this.relation = new DialogRelation(data.relation);
        if (data.messages && typeof data.messages === "object") this.messages = latestMessages(data.messages);
    }
}

/**
 * Result of probing a conversation with a user (`GET /v1/dialog?user_id=…`).
 * `id` is present only when the conversation already exists — otherwise it has to be created first.
 */
export class DialogWithUser extends BaseObject {
    declare id?: number;
    declare relation?: DialogRelation;
    declare chatmate?: Chatmate;
    /** The latest messages, oldest first. Only for an existing conversation. */
    declare messages?: MessagesResponse;
    declare unreadMsgCount?: number;
    declare createdAt?: number;
    declare signedQuery?: string;
    /** Centrifugo channel for live updates. */
    declare wsChannel?: string;

    constructor(data: Record<string, any> = {}) {
        super(data);
        if (data.chatmate) this.chatmate = new Chatmate(data.chatmate);
        if (data.relation) this.relation = new DialogRelation(data.relation);
        if (data.messages && typeof data.messages === "object") this.messages = latestMessages(data.messages);
    }
}

export class DialogsResponse extends BaseObject {
    declare data: Dialog[];
    declare extra?: { offset?: number; total?: number };

    constructor(data: Record<string, any> | null = {}) {
        super(data ?? {});
        this.data = listItems(data?.data, Dialog);
    }
}


/** Filters of a mass message. Together they narrow the circle. */
export interface BroadcastAudience {
    levelIds?: number[];
    /** How many months the subscription has lasted. */
    monthsFrom?: number;
    monthsTo?: number;
    /** How much the person has paid in total. */
    spentFrom?: number;
    spentTo?: number;
    /** People who cancelled a paid subscription. */
    cancelled?: boolean;
}

/** People a mass message would reach. The rows are not typed: none was seen live. */
export class BroadcastAudienceResponse extends BaseObject {
    declare data?: Record<string, any>[] | Record<string, any>;
    declare extra?: { offset?: number; total?: number };
}
