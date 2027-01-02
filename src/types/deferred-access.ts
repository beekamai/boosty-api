import { BaseObject } from "./base";
import type { SubscriptionLevel } from "./subscription";

/** Deferred access settings to save. The level has to be stated: `subscriptionLevelId`, or `subscriptionLevel` as read. */
export class EditedDeferredAccess extends BaseObject {
    declare isCommentsDenied: boolean;
    declare price: number;
    declare applyTime: number;
    declare reactionsDisabled?: boolean;
    declare isShowcaseVisible?: boolean;
    /** `null` for no level. Wins over `subscriptionLevel`. */
    declare subscriptionLevelId?: number | null;
    /** The level as the API returns it, so that read settings can be changed and sent back. */
    declare subscriptionLevel?: SubscriptionLevel | null;
}

/** Deferred access settings as read from the API. */
export class DeferredAccess extends EditedDeferredAccess {
    declare post?: { id: string };

    constructor(data: Record<string, any> = {}) {
        // For posts the API leaves the key out when there is no level: stated here, so that read settings can be saved back
        super({ subscriptionLevel: null, ...data });
    }
}

export class DeferredAccessResponse extends BaseObject {
    /** Null if the post has no deferred access. */
    declare data: DeferredAccess | null;

    constructor(data: Record<string, any> | null = {}) {
        super(data ?? {});
        const value = data?.data ?? data;
        const settings = value?.deferredAccess === undefined ? value : value.deferredAccess;
        this.data = settings?.price === undefined && settings?.applyTime === undefined ? null : new DeferredAccess(settings);
    }
}
