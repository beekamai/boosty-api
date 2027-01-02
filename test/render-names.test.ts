/* Smiles, mentions, styles and paragraphs: what people lost when a comment was rendered or a message was built. */
import { expect, test } from "bun:test";
import { API, Auth, blockEnd, buildMessage, getVideoSizes, MemoryAuthDataResolver, renderText, repairBlocks, type Video } from "../src";

const text = (value: string, ranges: number[][] = []) => ({ type: "text", content: JSON.stringify([value, "unstyled", ranges]), modificator: "" });
const mention = (name: string) => ({ type: "mention", id: 1, name });
const smile = (name: string) => ({ type: "smile", id: "s", name });
const styled = (blocks: unknown[], options = {}) => {
    const [out, entities] = renderText(blocks as never, options);
    return [out, entities.map((e) => `${e.type}:${out.slice(e.offset, e.offset + e.length)}`)];
};

test("a mention keeps the name and its place in the line", () => {
    expect(styled([mention("Ivan"), text(", thanks")])).toEqual(["Ivan, thanks", []]);
    /* The editor counts the name in the styled ranges. */
    expect(styled([text("hi "), mention("Bob"), text(" bold", [[0, 7, 4]])])).toEqual(["hi Bob bold", ["bold:bold"]]);
    expect(styled([{ type: "list", style: "unordered", items: [{ data: [text("a "), mention("Bob"), text(" b")] }] }])[0]).toBe("- a Bob b");
});

test("a smile is shown by name and does not shift the styles", () => {
    expect(styled([text("Hi "), smile("sun"), text(" bold tail", [[0, 4, 4]])])).toEqual(["Hi :sun: bold tail", ["bold:bold"]]);
    expect(styled([smile("moon")])).toEqual([":moon:", []]);
    for (const odd of [{ type: "smile" }, { type: "mention", name: 5 }]) expect(styled([text("a"), odd, text("b")])[0]).toBe("ab");
});

test("repair treats smiles and mentions as part of the paragraph", () => {
    const blocks = [mention("Bob"), { type: "link", url: "https://x.io/", explicit: true, content: JSON.stringify(["go \ud83d", "unstyled", []]) }, text("\\ude00 bold", [[0, 14, 4]])];
    expect(styled(repairBlocks(blocks as never))).toEqual(["Bobgo \ud83d\ude00 bold", ["text_link:go \ud83d\ude00", "bold:bold"]]);
});

test("strikethrough and code are entities, fractional ranges are not", () => {
    expect(styled([text("1000 900 x", [[3, 0, 4], [1, 9, 1]])])[1]).toEqual(["strikethrough:1000", "code:x"]);
    expect(styled([text("abc", [[0, 0.5, 2]])])[1]).toEqual([]);
});

test("a paragraph that starts with blank lines keeps its styles in place", () => {
    const end = { type: "text", content: "", modificator: "BLOCK_END" };
    expect(styled([text("a"), end, end, end, text("\n\n"), text("bold", [[0, 2, 4]])])[1]).toEqual(["bold:bold"]);
});

test("a message keeps its paragraphs", () => {
    const [out] = renderText(buildMessage(["First.", blockEnd(), "Here: ", { link: "https://x.io" }]) as never);
    expect(out).toBe("First.\nHere: https://x.io");
});

test("video sizes use Boosty's names, skip empty urls and say what went wrong", async () => {
    const api = new API({ auth: new Auth(new MemoryAuthDataResolver()) });
    const original = globalThis.fetch;
    const sizes = (metadata: unknown, status = 200) => {
        const options = JSON.stringify({ flashvars: { metadata: JSON.stringify(metadata) } }).replaceAll("&", "&amp;").replaceAll('"', "&quot;");
        globalThis.fetch = (async () => new Response(`<div data-options="${options}"></div>`, { status })) as never;
        return getVideoSizes(api, "\u0431\u043b\u043e\u0433", { url: "https://ok.ru/x" } as Video);
    };
    try {
        const found = await sizes({ videos: [{ name: "full", url: "https://v/1?a=1&b=2" }, { name: "sd", url: "" }, { name: "new", url: "https://v/2" }], hlsManifestUrl: "https://v/h" });
        expect(found.map((s) => [s.type as string, s.url])).toEqual([["full_hd", "https://v/1?a=1&b=2"], ["new", "https://v/2"], ["hls", "https://v/h"]]);
        await expect(sizes({})).rejects.toThrow("No videos");
        await expect(sizes({}, 404)).rejects.toThrow("404");
    } finally {
        globalThis.fetch = original;
    }
});
