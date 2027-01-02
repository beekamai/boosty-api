/* types/stream.ts: video streams and their chat. Field names come from the web client: no stream was seen live. */
import { BaseObject } from "./base";

/** A running or planned stream of a blog. */
export class Stream extends BaseObject {
    declare id: string;
    declare title?: string;
}

/** A page of the stream chat. */
export class StreamChatResponse extends BaseObject {
    declare data: Record<string, any>[];
    declare extra?: { isBaned?: boolean; banInfo?: { remainingTime?: number } | null; [key: string]: any };
}
