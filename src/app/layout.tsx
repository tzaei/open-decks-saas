import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import {
  Archivo,
  Big_Shoulders,
  Instrument_Sans,
  Mr_Dafoe,
  Space_Mono,
  Tilt_Neon,
} from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { CopyGuard } from "@/components/CopyGuard";
import "./globals.css";

/** Display — industrial signage lineage; carries the hero and DJ names. */
const bigShoulders = Big_Shoulders({
  variable: "--font-big-shoulders",
  // latin-ext too: names like MOTHRĀ, Ševčík or Łukasz keep their letters in the
  // same face. Browsers only fetch it when a page uses one of those letters.
  subsets: ["latin", "latin-ext"],
  weight: ["600", "700", "800"],
  display: "swap",
});

/** Body — quiet and readable under the display face. */
const instrument = Instrument_Sans({
  variable: "--font-instrument",
  // latin-ext too: names like MOTHRĀ, Ševčík or Łukasz keep their letters in the
  // same face. Browsers only fetch it when a page uses one of those letters.
  subsets: ["latin", "latin-ext"],
  display: "swap",
});

/** Utility — data: ranks, dates, counts, set times. */
const spaceMono = Space_Mono({
  variable: "--font-space-mono",
  // latin-ext too: names like MOTHRĀ, Ševčík or Łukasz keep their letters in the
  // same face. Browsers only fetch it when a page uses one of those letters.
  subsets: ["latin", "latin-ext"],
  weight: ["400", "700"],
  display: "swap",
});

/*
 * Season 2's faces. The Season 1 three above stay for the archive.
 *
 * Tilt Neon is drawn as bent glass tube, so OPEN DECKS reads as a sign on the
 * wall rather than type with a glow on it. Mr Dafoe is the hand-bent script
 * for "Season 2", the bar-sign half of the look. Archivo carries everything
 * that has to be read: prize, buttons, labels, with its width axis for the
 * wide uppercase labels.
 */
const tiltNeon = Tilt_Neon({
  variable: "--font-tilt-neon",
  // latin-ext too: names like MOTHRĀ, Ševčík or Łukasz keep their letters in the
  // same face. Browsers only fetch it when a page uses one of those letters.
  subsets: ["latin", "latin-ext"],
  display: "swap",
});

const mrDafoe = Mr_Dafoe({
  variable: "--font-mr-dafoe",
  // latin-ext too: names like MOTHRĀ, Ševčík or Łukasz keep their letters in the
  // same face. Browsers only fetch it when a page uses one of those letters.
  subsets: ["latin", "latin-ext"],
  weight: "400",
  display: "swap",
});

const archivo = Archivo({
  variable: "--font-archivo",
  // latin-ext too: names like MOTHRĀ, Ševčík or Łukasz keep their letters in the
  // same face. Browsers only fetch it when a page uses one of those letters.
  subsets: ["latin", "latin-ext"],
  axes: ["wdth"],
  display: "swap",
});

/**
 * The origin this page is actually being served from.
 *
 * Link previews need absolute URLs, and a hard-coded localhost produces cards
 * with no image anywhere but this laptop. Reading the forwarded host means the
 * same build produces correct previews from a tunnel, a preview deploy, and
 * production, with nothing to configure. NEXT_PUBLIC_SITE_URL still wins when
 * set, so production can pin its canonical domain.
 */
async function resolveSiteUrl(): Promise<string> {
  const configured = process.env.NEXT_PUBLIC_SITE_URL;
  if (configured && !configured.includes("localhost")) return configured;

  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  if (!host) return configured ?? "http://localhost:3000";

  const proto =
    h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

export async function generateMetadata(): Promise<Metadata> {
  const siteUrl = await resolveSiteUrl();

  return {
  metadataBase: new URL(siteUrl),
  title: {
    default: "OPEN DECKS. Best DJ in Denver | The Warehouse at the Tavern",
    template: "%s · OPEN DECKS",
  },
  description:
    "Denver's DJ competition at The Warehouse. Season 2 is open: sign up, get drawn on a Wednesday, and compete for a $6,000 six-month residency and Best DJ in Denver.",
  openGraph: {
    title: "OPEN DECKS Season 2 · Enter the draw",
    description:
      "Season 2 at The Warehouse, Denver. A $6,000 grand prize: a six-month residency. Sign up and get drawn.",
    url: siteUrl,
    siteName: "OPEN DECKS at The Warehouse",
    type: "website",
    // Season 2 card. A new filename rather than overwriting og-default.png, so
    // apps that cached the Season 1 picture by URL fetch the new one.
    images: [{ url: "/og-season2.png", width: 1200, height: 630, alt: "OPEN DECKS Season 2. Grand prize: a 6-month residency, $6,000 payout. Enter the draw." }],
  },
  twitter: { card: "summary_large_image" },
  // The Warehouse waveform — the one part of the mark that still reads at 16px.
  icons: {
    icon: [
      { url: "/favicon-16.png", sizes: "16x16", type: "image/png" },
      { url: "/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: "/apple-touch-icon.png",
  },
  };
}

export const viewport: Viewport = {
  themeColor: "#0b0b0e",
  colorScheme: "dark",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${bigShoulders.variable} ${instrument.variable} ${spaceMono.variable} ${tiltNeon.variable} ${mrDafoe.variable} ${archivo.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">
        <a href="#main" className="skip-link">
          Skip to content
        </a>
        {children}
        <CopyGuard />

        {/*
          Traffic and real-world load times.

          Vercel's own, rather than a tag manager: it sets no cookies and stores
          no identifiers, so the site needs no consent banner — which matters,
          because the one thing a competitor's page has to do is load and show a
          vote button, not argue about tracking first.

          Speed Insights measures what the room actually gets. Most of this
          traffic is phones on venue wifi at 11pm, and lab numbers from a laptop
          on fibre say nothing useful about that.

          Both are inert outside production, so local runs never pollute the
          numbers.
        */}
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  );
}
