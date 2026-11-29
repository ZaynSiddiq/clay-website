#!/usr/bin/env node

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const root = __dirname;
const srcDir = path.join(root, "src");
const outDir = path.join(root, "public");
const site = JSON.parse(fs.readFileSync(path.join(srcDir, "site.json"), "utf8"));

[site.socialImageWidth, site.socialImageHeight] = imageSize(path.join(outDir, site.socialImage));

site.jsonLd = JSON.stringify({
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${site.url}/#organization`,
      name: site.siteName,
      url: `${site.url}/`,
      logo: `${site.url}/${site.logo}`,
      sameAs: site.social.map((profile) => profile.url),
    },
    {
      "@type": "WebSite",
      "@id": `${site.url}/#website`,
      name: site.siteName,
      url: `${site.url}/`,
      inLanguage: "en-US",
      publisher: { "@id": `${site.url}/#organization` },
    },
  ],
}).replace(/</g, "\\u003c");

site.assetVersion = crypto
  .createHash("md5")
  .update(fs.readFileSync(path.join(outDir, "css/style.css")))
  .update(fs.readFileSync(path.join(outDir, "js/main.js")))
  .digest("hex")
  .slice(0, 8);

const readComponent = (name) =>
  fs.readFileSync(path.join(srcDir, "components", `${name}.html`), "utf8").replace(/\n+$/, "");

function lookup(key, ctx, where) {
  const value = key.startsWith("site.")
    ? key
        .slice(5)
        .split(".")
        .reduce((o, k) => o?.[k], site)
    : ctx[key];
  if (value === undefined && !key.startsWith("@"))
    throw new Error(`${where}: {{${key}}} is not defined`);
  return value;
}

function truthy(key, ctx) {
  const value = key.startsWith("site.") ? lookup(key, ctx, "condition") : ctx[key];
  return Array.isArray(value) ? value.length > 0 : Boolean(value);
}

function parseAttrs(text, ctx, where) {
  const attrs = {};
  for (const [, name, value] of text.matchAll(/([\w-]+)(?:="([^"]*)")?/g)) {
    attrs[name] = value === undefined ? "true" : substitute(value, ctx, where);
  }
  return attrs;
}

function dedent(text) {
  const lines = text.replace(/^\s*\n|\n\s*$/g, "").split("\n");
  const indents = lines.filter((l) => l.trim()).map((l) => l.match(/^[ \t]*/)[0].length);
  const cut = indents.length ? Math.min(...indents) : 0;
  return lines.map((l) => l.slice(cut)).join("\n");
}

const indentLines = (text, pad) =>
  text
    .split("\n")
    .map((l, i) => (i && l ? pad + l : l))
    .join("\n");

function substitute(text, ctx, where) {
  text = text.replace(/^([ \t]*)\{\{slot\}\}[ \t]*$/gm, (_, pad) =>
    ctx.slot
      ? ctx.slot
          .split("\n")
          .map((l) => (l ? pad + l : l))
          .join("\n")
      : "",
  );
  return text.replace(/\{\{([@\w.]+)\}\}/g, (_, key) => {
    const value = lookup(key, ctx, where);
    return value === undefined ? "" : value;
  });
}

const pageSlug = (file) => (file === "index.html" ? "./" : file.replace(/\.html$/, ""));

function expandEach(text, ctx, where) {
  const block = /^([ \t]*)\{\{#each ([\w.]+)\}\}[ \t]*\n([\s\S]*?)^\1\{\{\/each\}\}[ \t]*\n/gm;
  const slug = pageSlug(ctx.page);
  return text.replace(block, (_, pad, key, body) => {
    const list = key.startsWith("site.") ? lookup(key, ctx, where) : (ctx[key] ?? []);
    return list
      .map((item, i) => {
        const current = item.href === slug || (item.children ?? []).some((c) => c.href === slug);
        return render(body, { ...ctx, ...item, "@n": String(i + 1), current }, where);
      })
      .join("");
  });
}

// {{#if key}} / {{#unless key}}, either as whole-line blocks or inline.
function expandConditionals(text, ctx) {
  const keep = (tag, key) => truthy(key, ctx) === (tag === "if");
  return text
    .replace(
      /^[ \t]*\{\{#(if|unless) ([\w.]+)\}\}[ \t]*\n([\s\S]*?)^[ \t]*\{\{\/\1\}\}[ \t]*\n/gm,
      (_, tag, key, body) => (keep(tag, key) ? body : ""),
    )
    .replace(/\{\{#(if|unless) ([\w.]+)\}\}(.*?)\{\{\/\1\}\}/g, (_, tag, key, body) =>
      keep(tag, key) ? body : "",
    );
}

function expandIncludes(text, ctx, where) {
  let out = "";
  let pos = 0;

  for (;;) {
    const tag = /<include\b([^>]*?)(\/?)>/g;
    tag.lastIndex = pos;
    const m = tag.exec(text);
    if (!m) return out + text.slice(pos);
    out += text.slice(pos, m.index);

    let end = m.index + m[0].length;
    let slot = "";
    if (!m[2]) {
      const scan = /<include\b[^>]*?(\/?)>|<\/include>/g;
      scan.lastIndex = end;
      let depth = 1;
      let s;
      while ((s = scan.exec(text))) {
        if (s[0] === "</include>") {
          if (--depth === 0) break;
        } else if (!s[1]) depth++;
      }
      if (!s) throw new Error(`${where}: <include> is never closed`);
      slot = text.slice(end, s.index);
      end = s.index + s[0].length;
    }

    const { src, ...attrs } = parseAttrs(m[1], ctx, where);
    const lineStart = text.lastIndexOf("\n", m.index) + 1;
    const before = text.slice(lineStart, m.index);
    const pad = /^[ \t]*$/.test(before) ? before : "";

    const inner = slot.trim() ? dedent(render(slot, ctx, where)) : "";
    const html = render(readComponent(src), { ...ctx, ...attrs, slot: inner }, `${where} > ${src}`);
    out += indentLines(html, pad);
    pos = end;
  }
}

function render(text, ctx, where) {
  text = expandEach(text, ctx, where);
  text = expandConditionals(text, ctx);
  text = expandIncludes(text, ctx, where);
  return substitute(text, ctx, where);
}

function imageSize(file) {
  const buf = fs.readFileSync(file);
  if (buf.toString("ascii", 1, 4) === "PNG") return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
  let i = 2;
  while (i < buf.length) {
    if (buf[i] !== 0xff) break;
    const marker = buf[i + 1];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return [buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5)];
    }
    i += 2 + buf.readUInt16BE(i + 2);
  }
  throw new Error(`Could not read the size of ${file}`);
}

function addImageSizes(html) {
  return html.replace(/<img\b([^>]*)>/g, (tag, attrs) => {
    const src = attrs.match(/\bsrc="([^"]+)"/)?.[1];
    if (!src || /\bwidth=/.test(attrs) || !/\.(png|jpe?g)$/i.test(src)) return tag;
    const [w, h] = imageSize(path.join(outDir, src));
    return tag.replace(/(\bsrc="[^"]+")/, `$1 width="${w}" height="${h}"`);
  });
}

const pagesDir = path.join(srcDir, "pages");
const urls = [];
for (const file of fs.readdirSync(pagesDir).filter((f) => f.endsWith(".html"))) {
  const source = fs.readFileSync(path.join(pagesDir, file), "utf8");
  const canonical = `${site.url}/${file === "index.html" ? "" : pageSlug(file)}`;
  urls.push(canonical);
  let html = render(source, { page: file, canonical }, file);
  html = addImageSizes(html);
  html =
    html
      .split("\n")
      .filter((l) => l.trim())
      .join("\n") + "\n";
  fs.writeFileSync(path.join(outDir, file), html);
  console.log(`built ${file}`);
}

const sitemap = urls
  .sort((a, b) => (a === `${site.url}/` ? -1 : b === `${site.url}/` ? 1 : a.localeCompare(b)))
  .map((url) => `  <url><loc>${url}</loc></url>`)
  .join("\n");
fs.writeFileSync(
  path.join(outDir, "sitemap.xml"),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemap}\n</urlset>\n`,
);
fs.writeFileSync(
  path.join(outDir, "robots.txt"),
  `User-agent: *\nAllow: /\n\nSitemap: ${site.url}/sitemap.xml\n`,
);
