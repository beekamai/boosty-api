/* resources/showcase.ts: the showcase of paid posts and bundles. Needs the blog owner's rights. */
import { BaseResource, apiPath, commaList } from "../http";
import { objectBody } from "../types/list";
import { Showcase } from "../types/showcase";

export class ShowcaseResource extends BaseResource {
    /**
     * Whether the showcase is on and how much is in it.
     * @verified GET /v1/blog/{blog}/showcase (live 200 on the owner's blog, 403 for strangers)
     */
    async get(blogName: string): Promise<Showcase> {
        return new Showcase(objectBody(objectBody(await this.core.request("GET", apiPath`/v1/blog/${blogName}/showcase`)).data));
    }

    /**
     * A page of posts and bundles that can stand in the showcase, as the API returns it.
     * @verified GET /v1/blog/{blog}/showcase/items/ (live 200 on the owner's blog; the showcase was empty)
     */
    async items(
        blogName: string,
        options: { limit?: number; offset?: number | string; onlyVisible?: boolean } = {}
    ): Promise<Record<string, any>> {
        const json = await this.core.request("GET", apiPath`/v1/blog/${blogName}/showcase/items/`, {
            params: { limit: options.limit ?? 20, offset: options.offset, only_visible: options.onlyVisible },
        });
        return objectBody(json);
    }

    /**
     * Turn the showcase on or off.
     * @experimental PUT /v1/blog/{blog}/showcase/status, form `is_enabled`, from the web client
     */
    async setEnabled(blogName: string, enabled: boolean): Promise<true> {
        await this.core.request("PUT", apiPath`/v1/blog/${blogName}/showcase/status`, { form: { is_enabled: enabled } });
        return true;
    }

    /**
     * Show or hide items.
     * @experimental PUT /v1/blog/{blog}/showcase/items/, form `ids`, `is_visible`, from the web client
     */
    async setVisible(blogName: string, itemIds: (number | string)[], visible: boolean): Promise<true> {
        if (itemIds.length === 0) return true;
        await this.core.request("PUT", apiPath`/v1/blog/${blogName}/showcase/items/`, { form: { ids: commaList(itemIds), is_visible: visible } });
        return true;
    }

    /**
     * Move an item to another place.
     * @experimental PUT /v1/blog/{blog}/showcase/{id}/position, form `position`, from the web client
     */
    async move(blogName: string, itemId: number | string, position: number): Promise<true> {
        await this.core.request("PUT", apiPath`/v1/blog/${blogName}/showcase/${itemId}/position`, { form: { position } });
        return true;
    }
}
