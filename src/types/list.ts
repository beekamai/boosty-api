/** Empty list responses and gaps in a page must not be passed to model constructors. */
export function listItems<T>(value: unknown, Model: new (data: Record<string, unknown>) => T): T[] {
    if (!Array.isArray(value)) return [];
    const result: T[] = [];
    for (const item of value) {
        if (item && typeof item === "object" && !Array.isArray(item)) result.push(new Model(item));
    }
    return result;
}
