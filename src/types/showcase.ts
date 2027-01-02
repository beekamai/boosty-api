/* types/showcase.ts: the showcase of paid posts and bundles. */
import { BaseObject } from "./base";

export class Showcase extends BaseObject {
    declare isEnabled: boolean;
    declare blogId?: number;
    declare counters?: {
        total?: number; postsCount?: number; bundlesCount?: number;
        visibleTotal?: number; visiblePostsCount?: number; visibleBundlesCount?: number;
    };
}
