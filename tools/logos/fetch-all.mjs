// 1) Wikimedia Commons logos (via Wikidata, matched by federal IPEDS id), rendered as PNG
// 2) for the rest, the school's own large icon (>= 96px claimed). PNG/JPEG/GIF/ICO only; nothing is executed.
import fs from "node:fs"; import path from "node:path";
const [,, dir, collegesPath, outDir] = process.argv;
const UA = "SaysoLogoFetcher/1.0 (https://saysoplaces.com)";
const domains = [...new Set(JSON.parse(fs.readFileSync(collegesPath, "utf8")).rows.map(r => r[3]).filter(Boolean))];
const idToDomain = Object.fromEntries(fs.readFileSync(path.join(dir, "unitid-domain.csv"), "utf8").trim().split(/\r?\n/).slice(1).map(l => l.split(",")));
const wd = {}; for (const [id, file] of JSON.parse(fs.readFileSync(path.join(dir, "wikidata-logos.json"), "utf8"))){ const d = idToDomain[id]; if (d && !wd[d]) wd[d] = file; }
const results = {};
const tf = async (url, ms = 15000, accept = "*/*") => { const ac = new AbortController(); const t = setTimeout(() => ac.abort(), ms); try { return await fetch(url, { redirect: "follow", signal: ac.signal, headers: { "user-agent": UA, accept } }); } finally { clearTimeout(t); } };
const kind = b => b.length < 12 ? null : (b[0]===0x89&&b[1]===0x50&&b[2]===0x4e&&b[3]===0x47) ? "png" : (b[0]===0xff&&b[1]===0xd8) ? "jpg" : b.slice(0,3).toString()==="GIF" ? "gif" : (b[0]===0&&b[1]===0&&b[2]===1&&b[3]===0) ? "ico" : null;
const save = (domain, buf, src) => { const k = kind(buf); if (!k || buf.length > 2_000_000) return false; fs.writeFileSync(path.join(outDir, `${domain}.${k}`), buf); results[domain] = { src, kind: k, bytes: buf.length }; return true; };
async function pool(items, n, fn){ const q = [...items]; let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (q.length){ const x = q.shift(); await fn(x); if (++i % 200 === 0) console.log(`  ${i}/${items.length}`); } })); }
// --- 1. Wikimedia
const wdDomains = domains.filter(d => wd[d]);
console.log(`Wikimedia logos to fetch: ${wdDomains.length}`);
await pool(wdDomains, 4, async d => {
  const url = `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(wd[d])}?width=256`;
  for (let attempt = 0; attempt < 2; attempt++){
    try { const r = await tf(url, 20000, "image/png,image/*"); if (r.status === 429){ await new Promise(s => setTimeout(s, 3000)); continue; } if (r.ok && save(d, Buffer.from(await r.arrayBuffer()), "wikimedia:" + wd[d])) return; break; } catch {}
  }
});
console.log(`Wikimedia done: ${Object.keys(results).length}`);
// --- 2. schools' own large icons
const attr = (t, n) => { const m = t.match(new RegExp(`\b${n}\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))`, "i")); return m ? (m[2] ?? m[3] ?? m[4] ?? "") : ""; };
const sizeOf = s => { const m = String(s || "").match(/(\d+)\s*x\s*(\d+)/gi); return m ? Math.max(...m.map(x => parseInt(x))) : 0; };
const rest = domains.filter(d => !results[d]);
console.log(`Site icons to look for: ${rest.length}`);
await pool(rest, 16, async d => {
  let html = "", base = `https://${d}/`;
  for (const u of [`https://${d}/`, `https://www.${d}/`]){ try { const r = await tf(u, 12000, "text/html"); if (r.ok){ base = r.url; html = (await r.text()).slice(0, 400000); break; } } catch {} }
  const c = []; let manifest = null;
  for (const t of html.match(/<link\b[^>]*>/gi) || []){
    const rel = attr(t, "rel").toLowerCase(), href = attr(t, "href"), type = attr(t, "type").toLowerCase(); if (!href) continue;
    let url; try { url = new URL(href, base).href; } catch { continue; }
    if (rel.includes("manifest")){ manifest = url; continue; }
    if (rel.includes("mask-icon") || /svg|webp/.test(type) || /\.(svg|webp)(\?|$)/i.test(url)) continue;
    if (rel.includes("apple-touch-icon")) c.push({ url, size: sizeOf(attr(t, "sizes")) || 180 });
    else if (/\bicon\b/.test(rel)) c.push({ url, size: sizeOf(attr(t, "sizes")) });
  }
  if (manifest){ try { const m = await (await tf(manifest, 10000, "application/json")).json(); for (const ic of m.icons || []){ if (!ic.src || /svg|webp/i.test(ic.type || "") || /\.(svg|webp)(\?|$)/i.test(ic.src)) continue; c.push({ url: new URL(ic.src, manifest).href, size: sizeOf(ic.sizes) }); } } catch {} }
  try { c.push({ url: new URL("/apple-touch-icon.png", base).href, size: 180 }); } catch {}
  for (const x of c.filter(x => x.size >= 96).sort((a, b) => ((b.size <= 512) - (a.size <= 512)) || (b.size - a.size)).slice(0, 5)){
    try { const r = await tf(x.url, 12000, "image/*"); if (r.ok && save(d, Buffer.from(await r.arrayBuffer()), "site:" + x.url)) return; } catch {}
  }
});
fs.writeFileSync(path.join(outDir, "_results.json"), JSON.stringify(results, null, 1));
const by = Object.values(results).reduce((a, r) => (a[r.src.split(":")[0]] = (a[r.src.split(":")[0]] || 0) + 1, a), {});
console.log(`FINISHED: ${Object.keys(results).length}/${domains.length} colleges have a large logo`, by);
