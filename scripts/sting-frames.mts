import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Resvg } from "@resvg/resvg-js";
import { stingFrameSvg, STING_DURATION } from "../src/lib/sting.ts";

const DIR = join(process.cwd(), "src/assets/sting");
const KEYS = ["W","A","R","E1","H","O","U","S","E2","WAVE",
  "t0","t1","t2","t3","t4","t5","t6","t7","t8","t9","t10"];

const assets: Record<string,string> = {};
for (const k of KEYS) {
  assets[k] = `data:image/png;base64,${(await readFile(join(DIR, `${k}.png`))).toString("base64")}`;
}

const OUT = process.env.OUT_DIR ?? process.env.TMPDIR ?? "/tmp";
const times = [0.25, 0.55, 0.9, 1.45, 1.9, 2.4, 3.0, 3.4, 4.4];
let i = 0;
for (const t of times) {
  const svg = stingFrameSvg(t, { width: 1080, height: 1920, assets });
  const started = Date.now();
  const png = new Resvg(svg).render().asPng();
  await writeFile(`${OUT}/sting-${i++}.png`, png);
  console.log(t.toFixed(2), `${Date.now() - started}ms`);
}
console.log("duration", STING_DURATION);
