/* types/bundle.ts: bundles, the collections of posts sold together. */
import { BaseObject } from "./base";
import { Counter } from "./counters";
import { listItems } from "./list";
import type { Image } from "./media-types";
import { Post } from "./post";
import { Currency } from "./subscription";

export class Bundle extends BaseObject {
    declare id: string;
    declare blogId?: number;
    declare title?: string;
    declare description?: string;
    declare price?: number;
    declare currencyPrices?: Currency;
    declare hasAccess?: boolean;
    declare hidden?: boolean;
    declare sorting?: string;
    declare publishedPostsCounter?: number;
    declare accessiblePostsCounter?: number;
    declare contentCounters?: Counter[];
    declare thumbnail?: Image | null;
    declare promo?: Record<string, any> | null;
    /** Unix time, seconds. */
    declare createdAt?: number;
    declare updatedAt?: number;
    declare publishedAt?: number;
    declare deletedAt?: number | null;
}

/** Posts of a bundle (`{ data: { bundleItems }, extra }`); the list is lifted to `data`. */
export class BundlePostsResponse extends BaseObject {
    declare data: Post[];
    declare extra?: { isLast?: boolean; offset?: number };

    constructor(data: Record<string, any> | null = {}) {
        super(data ?? {});
        this.data = listItems(data?.data?.bundleItems, Post);
    }
}
