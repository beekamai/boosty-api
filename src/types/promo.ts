/* types/promo.ts: discounts on posts, bundles and subscription levels. */
import { BaseObject } from "./base";
import { listItems } from "./list";
import type { SubscriptionLevel } from "./subscription";

export class Promo extends BaseObject {
    declare id: number;
    declare type?: "discount" | "trial" | (string & {});
    declare targetType?: "post" | "bundle" | "subscription_level";
    declare description?: string | null;
    declare discount?: Record<string, any> | null;
    /** Only with `type: "trial"`. */
    declare trial?: { days?: number } | null;
    /** Who can use it. */
    declare access?: { newSubscriber?: boolean; oldPaidSubscriber?: boolean; accessOtherLevelSubscriber?: boolean; follower?: boolean } | null;
    /** `maxActivation` is null without a limit. */
    declare count?: { activation?: number; maxActivation?: number | null } | null;
    declare hasAccess?: boolean;
    declare isFinished?: boolean;
    declare linkId?: string;
    /** What is on sale: the post, the bundle or the level sits under its own key. */
    declare target?: { type?: string; subscriptionLevel?: SubscriptionLevel; [key: string]: any };
    /** Unix time, seconds. */
    declare startTime?: number;
    declare endTime?: number | null;
}

/** A page of discounts (`{ data: { promos }, extra }`); the list is lifted to `data`. */
export class PromosResponse extends BaseObject {
    declare data: Promo[];
    declare extra?: { isLast?: boolean; offset?: number | string };

    constructor(data: Record<string, any> = {}) {
        super(data);
        this.data = listItems(data.data?.promos, Promo);
    }
}

/** A discount on a post or a bundle. */
export interface NewDiscount {
    /** 1-99. */
    percent: number;
    /** How many people can use it; no limit by default. */
    maxActivations?: number;
    /** Unix time, seconds; no end by default. */
    endTime?: number;
    /** Who can use it: everyone unless you switch a group off. */
    forNewSubscribers?: boolean;
    forOldPaidSubscribers?: boolean;
    forOtherLevels?: boolean;
}
