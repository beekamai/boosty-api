import { listItems } from "./list";
import { BaseObject } from "./base";
import { BaseUser } from "./users";
import type { Promo } from "./promo";
import type { SubscriptionLevel } from "./subscription";

/**
 * Blog subscriber (GET /v1/blog/{blog}/subscribers). Fields verified against a live response:
 * payments — total paid by the subscriber over all time; price — current tier price;
 * onTime — subscription start date (unix sec); nextPayTime — next charge date;
 * status — "active" etc.; level — tier object (name/price/currencyPrices/...).
 */
export class Subscriber extends BaseUser {
    declare email?: string;
    declare payments?: number;
    declare price?: number;
    declare status?: string;
    declare subscribed?: boolean;
    declare onTime?: number;
    declare nextPayTime?: number;
    /** When the subscription ended, for those who left. */
    declare offTime?: number;
    /** The discount or trial the person came with. */
    declare promo?: Promo;
    declare isFeePaid?: boolean;
    declare isOfficial?: boolean;
    declare canWrite?: boolean;
    declare isBlackListed?: boolean;
    declare level?: SubscriptionLevel;
    /** @deprecated Boosty does not send it. Use `level.id`. */
    declare levelId?: number;
}

export class SubscribersResponse extends BaseObject {
    declare data: Subscriber[];
    /** Boosty returns total/offset/limit at the top level (without a nested extra). */
    declare total?: number;
    declare offset?: number | string;
    declare limit?: number;

    constructor(data: Record<string, any> | null = {}) {
        super(data ?? {});
        this.data = listItems(data?.data, Subscriber);
    }
}


/** What the blog owner sees about one subscriber: GET /v1/blog/{blog}/subscriber/{userId}/profile. */
export class SubscriberProfile extends BaseObject {
    declare user?: BaseUser & { email?: string; isBlogger?: boolean };
    /** Your private note, see `blog.setSubscriberNote`. */
    declare note?: string | null;
    declare canWrite?: boolean;
    declare isBlackListed?: boolean;
    declare isBlackListedByUser?: boolean;
    /** Totals over all time. */
    declare finance?: { payments?: number; refunds?: number };
    /** Times are unix time, seconds. */
    declare subscription?: {
        status?: string;
        onTime?: number;
        offTime?: number | null;
        lastPayTime?: number;
        nextPayTime?: number;
        subscriptionLevel?: SubscriptionLevel;
    } | null;
}
