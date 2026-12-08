import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";
import { privacyHtml } from "./build-privacy.ts";

/**
 * B4 theme-river-brand. The River mark replaces the gold-on-brown "m" in every place the app shows a logo, and the
 * manifest and privacy page leave the old brown and gold behind (PLAN 4.5).
 *
 * I1 the icon files: icon-512.png, icon-192.png and apple-touch-icon.png carry PNG headers of 512, 192 and 180 px;
 *    favicon.ico holds one 32 px PNG; favicon.svg (same name, check:update-now pins its precache) embeds a 32 px PNG.
 *    Both carry the same PNG, and decoded it has no pixel near the old gold or brown.
 * I2 the manifest lists the 192 and 512 px PNGs, and every icon it lists is a file in public/.
 * I3 index.html keeps the favicon.svg link and links apple-touch-icon.png; the manifest colours and the first-paint
 *    theme-color meta agree at the Stage ground #081A38.
 * G1 no #e1a01e (the old gold) or #13120d (the old brown) in index.html, any text file in public/ or the privacy page,
 *    with or without a contact; the privacy page takes the Stage ground and text, and its links and code are not gold.
 * S1 the icon set stays under 330 KB, so the offline cache grows by less than that (PLAN risk 9).
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const pub = (name: string) => join(root, "public", name);
const js = (value: unknown) => JSON.stringify(value);

let failures = 0;
const check = (ok: boolean, message: string) => {
  if (!ok) failures += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${message}`);
};

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** Width and height from a PNG's IHDR, or null when the bytes are not a PNG. */
function pngSize(bytes: Buffer): { width: number; height: number } | null {
  if (bytes.length < 24 || !bytes.subarray(0, 8).equals(PNG_SIGNATURE) || bytes.toString("latin1", 12, 16) !== "IHDR") return null;
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}
const read = (file: string) => (existsSync(file) ? readFileSync(file) : null);
const sizeText = (size: { width: number; height: number } | null) => (size ? `${size.width}x${size.height}` : "not a PNG");

// ---- I1 icon files ----
for (const [name, px] of [["icon-512.png", 512], ["icon-192.png", 192], ["apple-touch-icon.png", 180]] as const) {
  const bytes = read(pub(name));
  const size = bytes && pngSize(bytes);
  check(size?.width === px && size?.height === px, `I1 public/${name} is a ${px} px PNG (read ${bytes ? sizeText(size) : "no file"})`);
}

/** The PNG images inside an .ico: [width byte, height byte, PNG size or null] for each directory entry. */
function icoImages(bytes: Buffer) {
  if (bytes.length < 6 || bytes.readUInt16LE(0) !== 0 || bytes.readUInt16LE(2) !== 1) return null;
  return Array.from({ length: bytes.readUInt16LE(4) }, (_, i) => {
    const entry = 6 + i * 16;
    const length = bytes.readUInt32LE(entry + 8);
    const offset = bytes.readUInt32LE(entry + 12);
    return { w: bytes[entry] || 256, h: bytes[entry + 1] || 256, png: pngSize(bytes.subarray(offset, offset + length)) };
  });
}
const ico = read(pub("favicon.ico"));
const images = ico && icoImages(ico);
check(
  !!images && images.length === 1 && images[0].w === 32 && images[0].h === 32 && images[0].png?.width === 32 && images[0].png?.height === 32,
  `I1 public/favicon.ico holds one 32 px PNG (read ${js(images)})`,
);

const svg = read(pub("favicon.svg"))?.toString("utf8") ?? "";
const embeddedPngs = [...svg.matchAll(/href="data:image\/png;base64,([A-Za-z0-9+/=]+)"/g)].map((match) => Buffer.from(match[1], "base64"));
const embedded = embeddedPngs.map(pngSize);
check(embedded.length === 1 && embedded[0]?.width === 32 && embedded[0]?.height === 32, `I1 public/favicon.svg embeds one 32 px PNG (read ${js(embedded)})`);
check(/viewBox="0 0 32 32"/.test(svg) && !/<text\b/.test(svg), "I1 public/favicon.svg is the 32 px mark, not the drawn letter");

/** RGBA pixels of an 8-bit, non-interlaced RGB or RGBA PNG, or a reason it cannot be read that way. */
function pngPixels(png: Buffer): Uint8Array | string {
  const size = pngSize(png);
  if (!size) return "not a PNG";
  const depth = png[24], colour = png[25], interlace = png[28];
  const channels = colour === 2 ? 3 : colour === 6 ? 4 : 0;
  if (depth !== 8 || !channels || interlace !== 0) return `bit depth ${depth}, colour type ${colour}, interlace ${interlace}`;
  const idat: Buffer[] = [];
  for (let at = 8; at + 8 <= png.length; ) {
    const length = png.readUInt32BE(at);
    if (png.toString("latin1", at + 4, at + 8) === "IDAT") idat.push(png.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = size.width * channels;
  const rows = new Uint8Array(stride * size.height);
  for (let y = 0; y < size.height; y += 1) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x += 1) {
      const a = x >= channels ? rows[y * stride + x - channels] : 0;
      const b = y > 0 ? rows[(y - 1) * stride + x] : 0;
      const c = x >= channels && y > 0 ? rows[(y - 1) * stride + x - channels] : 0;
      const p = a + b - c;
      const paeth = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
      const predictor = [0, a, b, (a + b) >> 1, paeth][filter];
      if (predictor === undefined) return `row ${y} has filter ${filter}`;
      rows[y * stride + x] = (raw[y * (stride + 1) + 1 + x] + predictor) & 0xff;
    }
  }
  const rgba = new Uint8Array(size.width * size.height * 4);
  for (let i = 0; i < size.width * size.height; i += 1) {
    rgba.set(rows.subarray(i * channels, i * channels + 3), i * 4);
    rgba[i * 4 + 3] = channels === 4 ? rows[i * channels + 3] : 255;
  }
  return rgba;
}
const OLD_MARK = { gold: [0xe1, 0xa0, 0x1e], brown: [0x13, 0x12, 0x0d] } as const;
/** Visible pixels within 24 per channel of the old gold and the old brown. */
function oldMarkPixels(png: Buffer | undefined) {
  const rgba = png ? pngPixels(png) : "no PNG";
  if (typeof rgba === "string") return rgba;
  const near = (i: number, rgb: readonly number[]) => rgb.every((value, k) => Math.abs(rgba[i + k] - value) <= 24);
  const counts = { gold: 0, brown: 0 };
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] === 0) continue;
    if (near(i, OLD_MARK.gold)) counts.gold += 1;
    if (near(i, OLD_MARK.brown)) counts.brown += 1;
  }
  return counts;
}
const icoPng = ico && images?.length === 1 ? ico.subarray(ico.readUInt32LE(18), ico.readUInt32LE(18) + ico.readUInt32LE(14)) : undefined;
check(!!icoPng && embeddedPngs.length === 1 && icoPng.equals(embeddedPngs[0]), "I1 public/favicon.ico and public/favicon.svg carry the same 32 px PNG");
for (const [file, png] of [["favicon.ico", icoPng], ["favicon.svg", embeddedPngs[0]]] as const) {
  const found = oldMarkPixels(png);
  check(typeof found !== "string" && found.gold === 0 && found.brown === 0, `I1 public/${file}'s 32 px PNG has no old gold or brown pixels (read ${js(found)})`);
}

// ---- I2 manifest ----
type Icon = { src?: string; sizes?: string; type?: string; purpose?: string };
let manifest: { icons?: Icon[]; background_color?: string; theme_color?: string } = {};
try {
  manifest = JSON.parse(readFileSync(pub("manifest.webmanifest"), "utf8"));
} catch (error) {
  check(false, `I2 public/manifest.webmanifest parses (${(error as Error).message})`);
}
const icons = manifest.icons ?? [];
for (const [name, px] of [["icon-192.png", 192], ["icon-512.png", 512]] as const) {
  const listed = icons.find((icon) => icon.src?.replace(/^\.\//, "") === name);
  check(listed?.sizes === `${px}x${px}` && listed?.type === "image/png", `I2 the manifest lists ${name} as ${px}x${px} image/png (read ${js(listed ?? null)})`);
}
for (const icon of icons) {
  const file = pub(String(icon.src).replace(/^\.\//, ""));
  const bytes = read(file);
  const size = bytes && pngSize(bytes);
  const fits = icon.type !== "image/png" || (size !== null && icon.sizes === `${size.width}x${size.height}`);
  check(!!bytes && fits, `I2 manifest icon ${js(icon.src)} is a file in public/ of the size it claims (${icon.sizes}, read ${bytes ? sizeText(size) : "no file"})`);
}

// ---- I3 index.html and colours ----
const index = readFileSync(join(root, "index.html"), "utf8");
check(/<link rel="icon" href="\.\/favicon\.svg" type="image\/svg\+xml" \/>/.test(index), "I3 index.html keeps the favicon.svg link");
check(/<link rel="apple-touch-icon" href="\.\/apple-touch-icon\.png" \/>/.test(index), "I3 index.html links apple-touch-icon.png");
const meta = /<meta name="theme-color" content="(#[0-9A-Fa-f]{3,8})"/.exec(index)?.[1];
const STAGE = "#081a38";
check(meta?.toLowerCase() === STAGE, `I3 the theme-color meta is the Stage ground (read ${meta})`);
check(manifest.theme_color?.toLowerCase() === STAGE, `I3 the manifest theme_color is the Stage ground (read ${manifest.theme_color})`);
check(manifest.background_color?.toLowerCase() === STAGE, `I3 the manifest background_color is the Stage ground (read ${manifest.background_color})`);

// ---- G1 gold and brown gone ----
const OLD = /#(?:e1a01e|13120d)\b/i;
const TEXT_FILE = /\.(?:html?|css|js|json|svg|webmanifest|txt)$/i;
const texts: { file: string; text: string }[] = [{ file: "index.html", text: index }];
for (const name of readdirSync(join(root, "public"), { recursive: true }).map(String)) {
  if (TEXT_FILE.test(name) && statSync(pub(name)).isFile()) texts.push({ file: `public/${name.replaceAll("\\", "/")}`, text: readFileSync(pub(name), "utf8") });
}
const privacyPages = [
  { file: "privacy page (no contact set)", text: privacyHtml(undefined) },
  { file: "privacy page (contact set)", text: privacyHtml("Write to the band app owner") },
];
for (const { file, text } of [...texts, ...privacyPages]) {
  const hit = OLD.exec(text);
  check(!hit, `G1 ${file} has no old gold or brown${hit ? ` (found ${hit[0]})` : ""}`);
}
const privacy = privacyPages[0].text;
const body = /\bbody \{[^}]*\}/.exec(privacy)?.[0] ?? "";
check(/background: #081A38;/i.test(body) && /\bcolor: #EAF6FF;/i.test(body), `G1 the privacy page takes the Stage ground and text (read ${js(body)})`);
const GOLDS = /#(?:e1a01e|13120d|f5c542|b9b3a3|f2efe6)\b/i;
const head = /<head>[\s\S]*<\/head>/.exec(privacy)?.[0] ?? "";
check(!GOLDS.test(head), `G1 the privacy page head keeps none of the old gold, cream or brown-grey (read ${js(GOLDS.exec(head)?.[0] ?? null)})`);

// ---- S1 bytes ----
const ICON_SET = ["favicon.svg", "favicon.ico", "icon-192.png", "icon-512.png", "apple-touch-icon.png"];
const bytes = ICON_SET.reduce((sum, name) => sum + (existsSync(pub(name)) ? statSync(pub(name)).size : 0), 0);
check(bytes < 330_000, `S1 the icon set is ${bytes} bytes, under 330000`);

console.log(failures ? `${failures} FAIL` : "all ok");
process.exit(failures ? 1 : 0);
