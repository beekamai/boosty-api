/* types/list.ts: turns the list of a response into models. */
import { logger } from "../utils/logging";

/**
 * Lets a list response through only if Boosty did send the list. An empty body, an HTML stub or a list moved to
 * another key would read as "no subscribers", and code that syncs access by the list would drop everyone.
 * @param path keys down to the list, e.g. "data", "mediaPosts"
 * @throws TypeError unless there is an array at `path`, empty or with at least one object. Boosty sends `[]` for no items.
 */
export function listBody(body: any, ...path: string[]): any {
    const list = path.reduce((value, key) => (typeof value === "object" ? value?.[key] : undefined), body);
    if (!Array.isArray(list)) throw new TypeError(`Unexpected Boosty response: no list at "${path.join(".")}"`);
    if (list.length && !list.some(isItem)) throw new TypeError(`Unexpected Boosty response: no objects in the list at "${path.join(".")}"`);
    return body;
}

/**
 * The same for endpoints whose empty answer was not seen live: a missing list counts as empty as long as nothing
 * else has taken its place.
 * @param path `data` and, if the list is wrapped, its key inside
 */
export function sparseListBody(body: any, ...path: ["data", string?]): any {
    if (!isItem(body) || body.data === undefined || typeof body.data === "string") throw new TypeError('Unexpected Boosty response: no "data"');

    const key = path[1];
    const list = key === undefined ? body.data : body.data?.[key];
    const moved = key !== undefined && list === undefined && body.data !== null && Object.keys(body.data).length > 0;
    if (moved || (list != null && !Array.isArray(list))) throw new TypeError(`Unexpected Boosty response: no list at "${path.join(".")}"`);
    return body;
}

/** Lets a single object through: an empty answer would read as a balance of 0 or a user without a blog. */
export function objectBody(body: any): Record<string, any> {
    if (!isItem(body)) throw new TypeError("Unexpected Boosty response: no object");
    return body;
}

function isItem(item: unknown): item is Record<string, any> {
    return typeof item === "object" && item !== null && !Array.isArray(item);
}

/** Builds a model from every object of the list. Anything else in it is skipped with a warning. */
export function listItems<T>(value: unknown, Model: new (data: Record<string, any>) => T): T[] {
    if (!Array.isArray(value)) return [];

    const items = value.filter(isItem);
    if (items.length < value.length) logger.warn(`Skipped ${value.length - items.length} malformed ${Model.name} item(s) in a response`);

    return items.map((item) => new Model(item));
}
