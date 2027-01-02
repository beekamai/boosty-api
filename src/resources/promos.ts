/* resources/promos.ts: discounts of the blog. Needs the blog owner's rights. */
import { BaseResource, apiPath, commaList } from "../http";
import { sparseListBody } from "../types/list";
import { Promo, PromosResponse, type NewDiscount } from "../types/promo";

export interface PromoListOptions {
    /** Required by the API; defaults to 20. */
    limit?: number;
    offset?: number | string;
    targetTypes?: ("post" | "bundle" | "subscription_level")[];
    levelIds?: number[];
    onlyActive?: boolean;
}

function discountForm(discount: NewDiscount): Record<string, unknown> {
    if (!Number.isInteger(discount?.percent) || discount.percent < 1 || discount.percent > 99) {
        throw new TypeError("Invalid percent: pass a whole number from 1 to 99");
    }
    const { maxActivations, endTime } = discount;
    if (maxActivations !== undefined && !(Number.isInteger(maxActivations) && maxActivations > 0)) {
        throw new TypeError("Invalid maxActivations: pass a whole number above 0, or leave it out for no limit");
    }
    /* Milliseconds would give a discount without an end. */
    if (endTime !== undefined && !(endTime > Date.now() / 1000 && endTime < 1e11)) {
        throw new TypeError("Invalid endTime: pass a future unix time in seconds");
    }
    return {
        value: discount.percent,
        max_activation_count: maxActivations,
        end_time: endTime,
        access_new_subscriber: discount.forNewSubscribers ?? true,
        access_old_paid_subscriber: discount.forOldPaidSubscribers ?? true,
        access_other_level_subscriber: discount.forOtherLevels ?? true,
    };
}

export class PromosResource extends BaseResource {
    /**
     * Discounts of the blog, newest first.
     * @verified GET /v1/blog/{blog}/promo/ (live 200 on the owner's blog; 400 without `limit`)
     */
    async list(blogName: string, options: PromoListOptions = {}): Promise<PromosResponse> {
        const json = await this.core.request("GET", apiPath`/v1/blog/${blogName}/promo/`, {
            params: {
                limit: options.limit ?? 20,
                offset: options.offset,
                target_type: commaList(options.targetTypes),
                target_id: commaList(options.levelIds),
                only_active: options.onlyActive || undefined,
                sort_by: "start_time",
                sort_order: "desc",
            },
        });
        return new PromosResponse(sparseListBody(json, "data", "promos"));
    }

    /**
     * Put a post on sale.
     * @experimental POST /v1/blog/{blog}/post/{postId}/promo/, from the web client
     */
    async discountPost(blogName: string, postId: string, discount: NewDiscount): Promise<Promo> {
        const json = await this.core.request("POST", apiPath`/v1/blog/${blogName}/post/${postId}/promo/`, { form: discountForm(discount) });
        return new Promo(json?.data?.promo ?? {});
    }

    /**
     * Put a bundle on sale.
     * @experimental POST /v1/blog/{blog}/bundle/{bundleId}/promo/, from the web client
     */
    async discountBundle(blogName: string, bundleId: string, discount: NewDiscount): Promise<Promo> {
        const json = await this.core.request("POST", apiPath`/v1/blog/${blogName}/bundle/${bundleId}/promo/`, { form: discountForm(discount) });
        return new Promo(json?.data?.promo ?? {});
    }

    /**
     * End a discount now.
     * @experimental POST /v1/blog/{blog}/promo/{promoId}/finish, from the web client
     */
    async finish(blogName: string, promoId: number): Promise<true> {
        await this.core.request("POST", apiPath`/v1/blog/${blogName}/promo/${promoId}/finish`);
        return true;
    }
}
