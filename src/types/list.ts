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
