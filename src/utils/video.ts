import type { API } from "../client";
import { PlayerUrl, type PlayerUrlsSizeNames, type Video } from "../types/media-types";

/** Decodes HTML entities found in the player's data-options attribute. */
function decodeHtmlEntities(s: string): string {
    return s
        .replace(/&quot;/g, '"')
        .replace(/&#34;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&#39;/g, "'")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&amp;/g, "&");
}

/** The player names qualities its own way; Boosty's names are the ones in `PlayerUrlsSizeNames`. */
const SIZE_NAMES: Record<string, PlayerUrlsSizeNames> = {
    mobile: "tiny", lowest: "lowest", low: "low", sd: "medium", hd: "high", full: "full_hd", quad: "quad_hd", ultra: "ultra_hd",
};

/**
 * Extracts the list of available video sizes from the external player's HTML page (ok.ru).
 * Parses the embedded JSON `data-options` → flashvars.metadata.videos.
 */
export async function getVideoSizes(api: API, name: string, content: Video): Promise<PlayerUrl[]> {
    const response = await fetch(content.url, {
        headers: { "User-Agent": api.auth.headers["User-Agent"] ?? "", referer: `https://boosty.to/${encodeURIComponent(name)}` },
    });
    if (!response.ok) throw new Error(`The video player answered ${response.status}`);
    const options = /data-options="([^"]*)"/.exec(await response.text());
    if (!options) throw new Error("data-options not found in player HTML");

    let metadata: { videos?: { url?: string; name?: string }[]; hlsManifestUrl?: string };
    try {
        /* HTML entities (&quot; etc.) must be decoded before JSON.parse. */
        metadata = JSON.parse(JSON.parse(decodeHtmlEntities(options[1]!)).flashvars.metadata);
    } catch (e) {
        throw new Error(`Failed to parse video metadata: ${String(e)}`);
    }
    if (!Array.isArray(metadata?.videos)) throw new Error("No videos in the player metadata: the video may be private or deleted");

    /* Like in the API, a quality that is not ready yet has an empty url. */
    const sizes = metadata.videos.filter((size) => size?.url).map((size) => new PlayerUrl({ url: size.url, type: SIZE_NAMES[size.name ?? ""] ?? size.name }));
    if (metadata.hlsManifestUrl) sizes.push(new PlayerUrl({ url: metadata.hlsManifestUrl, type: "hls" }));
    return sizes;
}
