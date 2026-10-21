import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import console from 'node:console';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { URL } from 'node:url';

const root = new URL('../', import.meta.url);
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const approvedSvgHash = 'c78a2db5f89e9bd9e55c44f28d87aed251cc8769478ef12a74544381f565741b';
const original = await readFile(new URL('public/logo.svg', root));
assert.equal(sha256(original), approvedSvgHash, 'Use the user-supplied SVG byte-for-byte; do not trace, simplify or resample it.');

// Existing UI and README URLs are aliases of the unmodified original.
for (const asset of ['public/logo-54.svg', 'public/logo-108.svg', 'public/logo-160.svg', 'public/logo-320.svg', 'src-tauri/icon-source.svg']) {
  assert.deepEqual(await readFile(new URL(asset, root)), original, asset + ' must be the exact approved original, not a size-targeted reconstruction.');
}
const svg = original.toString('utf8');
assert.match(svg, /<svg\b[^>]*viewBox="0 0 1254 1254"/);
assert.doesNotMatch(svg, /<(?:script|foreignObject|rect|path|style|use)\b|\bon[a-z]+\s*=|javascript:|url\(/i, 'Do not add active content or a painted background.');
const images = [...svg.matchAll(/<image\b[^>]*\bhref="data:image\/png;base64,([A-Za-z0-9+/=]+)"[^>]*\/>/g)];
assert.equal(images.length, 1, 'The approved SVG contains one self-contained original PNG, not external artwork.');
assert.equal((svg.match(/(?:\s|:)href=/g) ?? []).length, 1, 'Reject extra external references.');
const embeddedPng = Buffer.from(images[0][1], 'base64');
assert.equal(sha256(embeddedPng), '97635310e2c1b2e42684d5b920093514190e031808e134c1d14bf0198387197c', 'Preserve the embedded original PNG without transcoding.');
assert.equal(embeddedPng.readUInt32BE(16), 1254);
assert.equal(embeddedPng.readUInt32BE(20), 1254);
assert.equal(embeddedPng[25], 6, 'The embedded original retains RGBA transparency.');

const shell = await readFile(new URL('src/app/AppShell.tsx', root), 'utf8');
assert.match(shell, /src="\/logo-54\.svg"/);
assert.match(shell, /srcSet="\/logo-108\.svg 2x"/);
const readme = await readFile(new URL('README.md', root), 'utf8');
assert.match(readme, /src="public\/logo-160\.svg"/);
assert.match(readme, /srcset="public\/logo-320\.svg 2x"/);
const entry = await readFile(new URL('index.html', root), 'utf8');
assert.match(entry, /rel="icon"[^>]*href="\/logo-54\.svg"/);
const config = JSON.parse(await readFile(new URL('src-tauri/tauri.conf.json', root), 'utf8'));
assert.ok(config.bundle.icon.includes('icons/icon.ico'));
assert.ok(config.bundle.icon.includes('icons/128x128.png'));
for (const [name, size] of [['32x32.png', 32], ['64x64.png', 64], ['128x128.png', 128], ['128x128@2x.png', 256], ['icon.png', 512]]) {
  const png = await readFile(new URL('src-tauri/icons/' + name, root));
  assert.equal(png.readUInt32BE(16), size);
  assert.equal(png.readUInt32BE(20), size);
  assert.equal(png[25], 6, 'Native PNG must preserve RGBA transparency.');
}
const ico = await readFile(new URL('src-tauri/icons/icon.ico', root));
assert.equal(ico.readUInt16LE(2), 1);
assert.ok(ico.readUInt16LE(4) >= 6, 'Windows icon needs multiple native sizes.');
console.log('Approved original SVG is byte-identical across UI, README, favicon and native source; embedded PNG is unmodified and self-contained. Native icon sizes and RGBA headers verified.');
