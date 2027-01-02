/* utils/message.ts — assembles content blocks for SENDING a message to a chat/comment.
   Boosty format: an array of blocks; the content field is a JSON string ["text","unstyled",[]]. */

export type ContentBlock = Record<string, unknown>;
type MessageBlock = ContentBlock & { type: string };

export function textBlock(text: string): MessageBlock {
    return { type: "text", content: JSON.stringify([text, "unstyled", []]), modificator: "" };
}

export function linkBlock(url: string): MessageBlock {
    return { type: "link", content: JSON.stringify([url, "unstyled", []]), url, explicit: false };
}

/** Ends a paragraph. Without it the blocks run on in one line, and a newline inside a text does not help. */
export function blockEnd(): MessageBlock {
    return { type: "text", content: "", modificator: "BLOCK_END" };
}

/**
 * Convenience builder: an array of strings/links → blocks.
 * A `{ link: "https://..." }` item becomes a link block, a string becomes a text block, ready blocks stay as they are.
 * The parts go one right after another: put a space into the text or `blockEnd()` between paragraphs.
 */
export function buildMessage(parts: Array<string | { link: string } | MessageBlock>): MessageBlock[] {
    return parts.map((p) => (typeof p === "string" ? textBlock(p) : "type" in p ? (p as MessageBlock) : linkBlock((p as { link: string }).link)));
}
