/* types/catalog.ts: the public catalog of authors and personal recommendations. */
import { BaseObject } from "./base";
import { listItems } from "./list";

/** A blog as the catalog shows it. Other fields stay behind the index signature. */
export class CatalogBlog extends BaseObject {
    declare blogUrl: string;
    declare title?: string;
    /** Name of the author. */
    declare name?: string;
    declare id?: number;
    declare avatarUrl?: string;
    declare coverUrl?: string;
    declare count?: { subscribers?: number };
    declare hasAdultContent?: boolean;
    /** Only in recommendations. */
    declare category?: { mnemonic?: string };
}

/** A recommended blog (`{ author, recommendationInfo }`); the author is lifted to the top level. */
export class RecommendedBlog extends CatalogBlog {
    declare recommendationInfo?: { source?: string; score?: number | null };

    constructor(data: Record<string, any> = {}) {
        super({ ...data.author, recommendationInfo: data.recommendationInfo });
    }
}

/** A page of one category. */
export class CatalogCategory extends BaseObject {
    declare authors: CatalogBlog[];
    declare isLast?: boolean;
    declare offset?: number;

    constructor(data: Record<string, any> = {}) {
        super(data);
        this.authors = listItems(data.authors, CatalogBlog);
    }
}

/** The catalog page (`{ data: { categories, popular, floors } }`), lifted to the top level. */
export class Catalog extends BaseObject {
    /** Pass the `mnemonic` of a category to `catalog.category`. */
    declare categories: { mnemonic?: string; [key: string]: any }[];
    declare popular: CatalogBlog[];
    /** Blocks of the page, one per category. */
    declare floors: Record<string, any>[];

    constructor(data: Record<string, any> = {}) {
        super(data);
        this.categories = Array.isArray(data.categories) ? data.categories : [];
        this.popular = listItems(data.popular, CatalogBlog);
        this.floors = Array.isArray(data.floors) ? data.floors : [];
    }
}
