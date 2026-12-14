import { NextResponse } from "next/server";

export interface GifItem {
  id: string;
  title: string;
  url: string;
  previewUrl: string;
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const q = (searchParams.get("q") ?? "cricket celebration").trim();

  const giphyKey = process.env.GIPHY_API_KEY;
  const tenorKey = process.env.TENOR_API_KEY;

  if (giphyKey) {
    try {
      const url = `https://api.giphy.com/v1/gifs/search?api_key=${encodeURIComponent(
        giphyKey
      )}&q=${encodeURIComponent(q)}&limit=12&rating=pg`;
      const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
      if (res.ok) {
        const json = await res.json();
        const items: GifItem[] = (json.data ?? []).map(
          (g: {
            id: string;
            title: string;
            images?: {
              fixed_height?: { url: string };
              fixed_height_small?: { url: string };
            };
          }) => ({
            id: g.id,
            title: g.title || "GIF",
            url: g.images?.fixed_height?.url ?? "",
            previewUrl:
              g.images?.fixed_height_small?.url ??
              g.images?.fixed_height?.url ??
              "",
          })
        );
        return NextResponse.json({
          provider: "giphy",
          configured: true,
          gifs: items.filter((i) => i.url),
        });
      }
    } catch {
      // Fall through to unconfigured notice
    }
  }

  if (tenorKey) {
    try {
      const url = `https://tenor.googleapis.com/v2/search?q=${encodeURIComponent(
        q
      )}&key=${encodeURIComponent(tenorKey)}&limit=12&media_filter=gif`;
      const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
      if (res.ok) {
        const json = await res.json();
        const items: GifItem[] = (json.results ?? []).map(
          (r: {
            id: string;
            content_description?: string;
            media_formats?: {
              gif?: { url: string };
              tinygif?: { url: string };
            };
          }) => ({
            id: r.id,
            title: r.content_description || "GIF",
            url: r.media_formats?.gif?.url ?? "",
            previewUrl:
              r.media_formats?.tinygif?.url ?? r.media_formats?.gif?.url ?? "",
          })
        );
        return NextResponse.json({
          provider: "tenor",
          configured: true,
          gifs: items.filter((i) => i.url),
        });
      }
    } catch {
      // Fall through
    }
  }

  return NextResponse.json({
    provider: "none",
    configured: false,
    gifs: [],
    note: "No GIPHY_API_KEY or TENOR_API_KEY configured. Text & emoji reactions remain active.",
  });
}
