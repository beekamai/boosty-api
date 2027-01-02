/* backup-posts.ts — saves every post of a blog you can read as a Markdown file: text, links, image and file URLs. */
/* A post that is closed now but was saved earlier keeps its file. Links to files carry a signature that may expire. */
/* Old posts go through the experimental repair of Boosty editor artifacts (split emoji, swallowed link words). */
/* Run: bun run examples/backup-posts.ts <blog> [outDir=backup-<blog>]. Public posts work without auth.json. */
import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { API, renderText, type Post } from "../src";

const blog = process.argv[2];
if (!blog) throw new Error("usage: bun run examples/backup-posts.ts <blog> [outDir]");
const outDir = process.argv[3] ?? `backup-${blog.replace(/[^\w-]/g, "_")}`;
mkdirSync(outDir, { recursive: true });

const api = new API();

/* Post text is written by the author: escape it so it stays text, and keep URLs inside <...>. */
const esc = (s: string) => s.replace(/[\\`*_[\]<>!#|~&]/g, "\\$&");
const safeUrl = (url: string) => url.replace(/[<>\s\\]/g, encodeURIComponent);

interface Span {
    start: number;
    end: number;
    open: string;
    close: string;
}

const MARKS: Record<string, string> = { bold: "**", strikethrough: "~~" };

/**
 * post.text gives plain text plus UTF-16 entities. Links, bold, italic and strikethrough become Markdown; at every
 * range boundary the open marks are closed back to the shared outer ones and reopened, so crossing ranges stay valid.
 */
function toMarkdown(post: Post): string {
    const [text, entities] = renderText(post.data, { repair: true });
    const spans: Span[] = [];
    for (const e of entities) {
        /* Only http(s) becomes a link, so a javascript: URL cannot turn clickable in a viewer. */
        const link = e.type === "text_link" && /^https?:\/\//i.test(e.url ?? "");
        if (!link && e.type !== "italic" && !MARKS[e.type]) continue;
        /* Marks do not reach over a line break: each line of the range gets its own pair. */
        const last = Math.min(e.offset + e.length, text.length);
        for (let from = e.offset; from < last; ) {
            const newline = text.indexOf("\n", from);
            const next = newline === -1 || newline > last ? last : newline;
            let start = from;
            let end = next;
            from = next + 1;
            /* Markdown ignores ** next to whitespace: shrink each range to its visible characters. */
            while (start < end && /\s/.test(text[start])) start++;
            while (end > start && /\s/.test(text[end - 1])) end--;
            if (start >= end) continue;
            /* Italic takes _ so it never merges with a neighbouring **, except inside a word, where only * works. */
            const inWord = /[\p{L}\p{N}]/u.test(text[start - 1] ?? "") || /[\p{L}\p{N}]/u.test(text[end] ?? "");
            const mark = MARKS[e.type] ?? (inWord ? "*" : "_");
            spans.push(link ? { start, end, open: "[", close: `](<${safeUrl(e.url!)}>)` } : { start, end, open: mark, close: mark });
        }
    }
    /* Outer ranges first: the order of the open-marks stack. */
    spans.sort((a, b) => a.start - b.start || b.end - a.end);

    /* Boosty stores a bold run split at block and range edges; touching runs of one style would print as "****". */
    const merged: Span[] = [];
    const latest = new Map<string, Span>();
    for (const span of spans) {
        const prev = span.open === "[" ? undefined : latest.get(span.open);
        if (prev && prev.end >= span.start) {
            prev.end = Math.max(prev.end, span.end);
            continue;
        }
        latest.set(span.open, span);
        merged.push(span);
    }

    const cuts = [...new Set([0, text.length, ...merged.flatMap((s) => [s.start, s.end])])].sort((a, b) => a - b);
    let out = "";
    let stack: Span[] = [];
    let upcoming = 0;
    for (let i = 0; i + 1 < cuts.length; i++) {
        const active = stack.filter((s) => s.end > cuts[i]);
        while (upcoming < merged.length && merged[upcoming].start <= cuts[i]) active.push(merged[upcoming++]);
        let keep = 0;
        while (keep < stack.length && keep < active.length && stack[keep] === active[keep]) keep++;
        for (let j = stack.length - 1; j >= keep; j--) out += stack[j].close;
        for (let j = keep; j < active.length; j++) out += active[j].open;
        stack = active;
        out += esc(text.slice(cuts[i], cuts[i + 1]));
    }
    for (let j = stack.length - 1; j >= 0; j--) out += stack[j].close;
    return out
        /* Four spaces in front would make a code block; list items keep their indent. */
        .replace(/^ {4,}(?! *(?:-|\d+\.) )/gm, "")
        /* A single newline does not break a Markdown paragraph. */
        .replace(/\n+/g, (m) => (m.length === 1 ? "\n\n" : m));
}

/** One line per attachment. Files and audio open only with the signature of the post. */
function attachments(post: Post): string[] {
    return (post.data ?? []).flatMap((b: any) => {
        if (b.type === "image") return b.url ? [`![](<${safeUrl(b.url)}>)`] : [];
        if (!["file", "audio_file", "video", "ok_video", "bunny_video", "ok_stream", "audio"].includes(b.type)) return [];
        const signed = b.type === "file" || b.type === "audio_file" ? `${b.url ?? ""}${post.signedQuery ?? ""}` : (b.url ?? "");
        const label = esc(b.title || b.type);
        return [/^https?:\/\//i.test(signed) ? `[${label}](<${safeUrl(signed)}>)` : `${label} (no link)`];
    });
}

/** A crash halfway must not leave half a file in place of a whole one. */
function save(path: string, content: string): void {
    writeFileSync(`${path}.tmp`, content);
    renameSync(`${path}.tmp`, path);
}

let saved = 0;
let locked = 0;
let offset: string | undefined;
for (;;) {
    const page = await api.posts.list(blog, { limit: 20, offset });
    for (const post of page.data ?? []) {
        /* The id becomes a file name: accept only what Boosty ids look like. */
        if (!post.id || !/^[\w-]+$/.test(post.id)) continue;
        const day = new Date((post.publishTime ?? post.createdAt ?? 0) * 1000).toISOString().slice(0, 10);
        const path = join(outDir, `${day}-${post.id}.md`);
        if (post.hasAccess === false) locked++;
        /* The subscription has ended or the session is gone: the copy saved earlier is worth more than a stub. */
        if (post.hasAccess === false && existsSync(path)) continue;

        const body = post.hasAccess === false ? "_No access to this post with the current account._" : toMarkdown(post);
        const md = [`# ${esc(post.title || "(untitled)")}`, "", `${day} · <${post.url}>`, "", body, "", ...attachments(post)].join("\n");
        save(path, md.trimEnd() + "\n");
        saved++;
    }
    const next = page.extra?.offset;
    if (page.extra?.isLast !== false || !next || next === offset) break;
    offset = next;
}
console.log(`${saved} posts saved to ${outDir}${locked ? `, ${locked} without access now (title and link only, or the copy saved earlier)` : ""}`);
