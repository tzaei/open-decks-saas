/**
 * The stand-in portrait, generated with the right initials.
 *
 * The eleven hand-made placeholder SVGs in /public/dj each carry a fixture
 * competitor's initials baked into the artwork — put one on a real DJ and the
 * board says "NS" over somebody called Kilobyte, which reads as a bug rather
 * than a placeholder. This route rebuilds the exact same design (gradient
 * wash, record rings, grain, PHOTO PENDING) around the actual competitor's
 * initials, with the colorway picked by the same hash that keeps a DJ's face
 * stable everywhere.
 *
 * The spec is `{seed}-{initials}.svg` and everything is derived from it, so
 * the URL is cacheable forever: same DJ, same image, byte for byte.
 */

const B = {
  basement: "#0b0b0e",
  bone: "#ede9df",
  gold: "#e7b857",
  haze: "#ff3eb5",
  acid: "#b8f135",
  reflection: "#5fb4ff",
};

/** Colorways in the site's palette — never new hues. */
const WAYS: [string, string][] = [
  [B.gold, B.haze],
  [B.haze, B.reflection],
  [B.acid, B.reflection],
  [B.reflection, B.haze],
  [B.gold, B.acid],
  [B.haze, B.gold],
];

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ spec: string }> },
) {
  const { spec } = await params;
  const match = /^(\d+)-([A-Z0-9]{1,3})\.svg$/.exec(spec);
  if (!match) return new Response("Not found", { status: 404 });

  const seed = Number(match[1]);
  const initials = match[2];

  const [a, b] = WAYS[seed % WAYS.length];
  // The rotations vary per DJ the way the hand-made set varied per file.
  const gradRotate = (seed * 37) % 360;
  const ringRotate = (seed * 71) % 360;
  const spotX = 30 + (seed % 5) * 10;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 500" width="400" height="500">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1"
      gradientTransform="rotate(${gradRotate} 0.5 0.5)">
      <stop offset="0" stop-color="${a}" stop-opacity="0.85"/>
      <stop offset="0.55" stop-color="${b}" stop-opacity="0.5"/>
      <stop offset="1" stop-color="${B.basement}" stop-opacity="0.9"/>
    </linearGradient>
    <radialGradient id="spot" cx="${spotX}%" cy="40%" r="62%">
      <stop offset="0" stop-color="${a}" stop-opacity="0.55"/>
      <stop offset="1" stop-color="${a}" stop-opacity="0"/>
    </radialGradient>
    <filter id="grain">
      <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="3"/>
      <feColorMatrix type="saturate" values="0"/>
      <feComponentTransfer><feFuncA type="linear" slope="0.16"/></feComponentTransfer>
      <feComposite operator="in" in2="SourceGraphic"/>
    </filter>
  </defs>

  <rect width="400" height="500" fill="${B.basement}"/>
  <rect width="400" height="500" fill="url(#g)"/>
  <rect width="400" height="500" fill="url(#spot)"/>

  <g transform="rotate(${ringRotate} 200 250)" opacity="0.28">
    <circle cx="200" cy="250" r="150" fill="none" stroke="${B.bone}" stroke-width="1"/>
    <circle cx="200" cy="250" r="112" fill="none" stroke="${B.bone}" stroke-width="1"/>
    <circle cx="200" cy="250" r="74" fill="none" stroke="${B.bone}" stroke-width="1"/>
    <path d="M 200 100 A 150 150 0 0 1 350 250" fill="none" stroke="${B.bone}" stroke-width="4"/>
  </g>

  <rect width="400" height="500" filter="url(#grain)" fill="${B.bone}" opacity="0.5"/>

  <!-- The figure: head and shoulders, cut dark against the color the way a
       body reads against warehouse light. -->
  <g fill="${B.basement}" opacity="0.62">
    <circle cx="200" cy="212" r="62"/>
    <path d="M 78 452 C 78 344 132 296 200 296 C 268 296 322 344 322 452 L 322 500 L 78 500 Z"/>
  </g>
  <text x="200" y="470" text-anchor="middle" font-family="monospace"
    font-size="12" fill="${B.bone}" opacity="0.6" letter-spacing="4">PHOTO PENDING · ${initials}</text>
</svg>`;

  return new Response(svg, {
    headers: {
      "content-type": "image/svg+xml",
      // Fully derived from the URL — cache hard.
      "cache-control": "public, max-age=31536000, immutable",
    },
  });
}
