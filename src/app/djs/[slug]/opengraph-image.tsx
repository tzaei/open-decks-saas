import { ImageResponse } from "next/og";
import { getDjBySlug } from "@/lib/data";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "OPEN DECKS competitor";

/**
 * Per-DJ share card, so a profile posted to a story looks intentional rather
 * than like a generic link. Built from primitives only — no fonts fetched at
 * request time, because a share card that fails to render is worse than a
 * plain one.
 */
export default async function Image({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const dj = await getDjBySlug(slug);
  const name = dj?.stage_name ?? "OPEN DECKS";
  const meta = dj
    ? [dj.city, ...(dj.genres ?? []).slice(0, 2)].filter(Boolean).join(" · ")
    : "The Warehouse · Denver";

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background:
            "radial-gradient(120% 90% at 50% 10%, #3a0f2c 0%, #14060f 45%, #0b0b0e 100%)",
          padding: 72,
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div
            style={{
              fontSize: 22,
              letterSpacing: 10,
              color: "#e7b857",
              textTransform: "uppercase",
              display: "flex",
            }}
          >
            Open Decks · The Warehouse
          </div>
          <div
            style={{
              marginTop: 28,
              fontSize: name.length > 14 ? 96 : 128,
              fontWeight: 800,
              color: "#ff3eb5",
              letterSpacing: -2,
              lineHeight: 1,
              display: "flex",
            }}
          >
            {name}
          </div>
          <div
            style={{
              marginTop: 22,
              fontSize: 30,
              color: "#a8a49b",
              letterSpacing: 3,
              textTransform: "uppercase",
              display: "flex",
            }}
          >
            {meta}
          </div>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "flex-end",
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div
              style={{
                fontSize: 46,
                fontWeight: 800,
                color: "#ede9df",
                display: "flex",
              }}
            >
              Vote daily
            </div>
            <div
              style={{
                marginTop: 10,
                fontSize: 24,
                color: "#a8a49b",
                display: "flex",
              }}
            >
              Best DJ in Denver · $12,000 grand prize
            </div>
          </div>

          {/*
            The platter, reduced to what survives at share-card size.

            Concentric rings rather than a conic gradient: satori — the renderer
            behind next/og — cannot parse `conic-gradient` and throws on the
            whole card, which meant every shared DJ link came through with a
            broken preview. Only linear and radial gradients are safe here.
          */}
          <div
            style={{
              width: 180,
              height: 180,
              borderRadius: 90,
              background:
                "radial-gradient(circle at 50% 50%, #2a0f22 0%, #14060f 62%, #0b0b0e 100%)",
              border: "3px solid #ff2ea8",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <div
              style={{
                width: 122,
                height: 122,
                borderRadius: 61,
                border: "2px solid #8d1568",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <div
                style={{
                  width: 56,
                  height: 56,
                  borderRadius: 28,
                  background: "#0b0b0e",
                  border: "2px solid #e7b857",
                  display: "flex",
                }}
              />
            </div>
          </div>
        </div>
      </div>
    ),
    size,
  );
}
