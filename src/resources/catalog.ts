/* resources/catalog.ts: finding blogs, the public catalog and your own recommendations. */
import { BaseResource, apiPath } from "../http";
import { Catalog, CatalogBlog, CatalogCategory, RecommendedBlog } from "../types/catalog";
import { listBody, listItems, objectBody, sparseListBody } from "../types/list";

export class CatalogResource extends BaseResource {
    /**
     * Categories and popular authors.
     * @verified GET /v1/catalog/ (live 200)
     */
    async get(): Promise<Catalog> {
        return new Catalog(objectBody(objectBody(await this.core.request("GET", "/v1/catalog/")).data));
    }

    /**
     * A page of authors of one category.
     * @verified GET /v1/catalog/category/{mnemonic}/ (live 200)
     */
    async category(mnemonic: string, options: { limit?: number; offset?: number | string } = {}): Promise<CatalogCategory> {
        const json = await this.core.request("GET", apiPath`/v1/catalog/category/${mnemonic}/`, {
            params: { limit: options.limit, offset: options.offset },
        });
        return new CatalogCategory(listBody(json, "data", "authors").data);
    }

    /**
     * Authors recommended to you, or next to one blog. Needs authorization.
     * @verified GET /v1/recommendations/author/ and /v1/blog/{blog}/recommendations/author/ (live 200; the second was empty for every blog tried)
     */
    async recommendations(blogName?: string): Promise<RecommendedBlog[]> {
        const path = blogName === undefined ? "/v1/recommendations/author/" : apiPath`/v1/blog/${blogName}/recommendations/author/`;
        return listItems(sparseListBody(await this.core.request("GET", path), "data", "authors").data?.authors, RecommendedBlog);
    }

    /**
     * Blogs you opened lately. Needs authorization.
     * @verified GET /v1/recently-viewed/blog/ (live 200)
     */
    async recentlyViewed(): Promise<CatalogBlog[]> {
        return listItems(sparseListBody(await this.core.request("GET", "/v1/recently-viewed/blog/"), "data", "blogs").data?.blogs, CatalogBlog);
    }
}
