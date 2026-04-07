# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
# Install dependencies
pnpm install

# Run the tool (development)
pnpm meta <sitemap-url-or-file> [options]

# Build for production
pnpm tsc

# Run compiled output
node dist/sitemap-meta.js <sitemap-url-or-file> [options]
```

There are no test scripts defined. The tool is exercised by running it directly against a sitemap URL or local file.

## Architecture

This is a single-file TypeScript CLI tool at [src/sitemap-meta.ts](src/sitemap-meta.ts). It has no separate modules or build pipeline beyond `tsc`.

**Data flow:**
1. `parseArgs` — parses `process.argv` manually (no arg-parsing library); the first positional arg is the sitemap source.
2. `parseSitemap` — fetches/reads the sitemap XML (or `.gz`), parses it with `fast-xml-parser`. If the root is `<sitemapindex>`, it recurses into each nested sitemap URL to collect all leaf `<loc>` URLs.
3. Exclusion filter — removes URLs whose prefix matches any `--exclude` value.
4. Concurrent fetch loop — uses `p-limit` to cap concurrent HTTP requests. Each URL is fetched via `undici`'s `fetch`, parsed with `cheerio` to extract `<title>` and `<meta>` tags.
5. Output — results are either JSON (`JSON.stringify`) or CSV (`toCSV`), written to stdout or a file.

**Key types:**
- `UrlRecord` — the output shape per URL: `url`, `title`, `description`, `status`, `isEmptyDescription`, `isDefaultDescription`, `error`.
- `CliOptions` — all runtime options with defaults defined in `DEFAULTS`.

**Important behaviors:**
- Progress/diagnostic messages go to `stderr`; only the data output goes to `stdout`, making it safe to pipe JSON to tools like `jq`.
- Description matching via `--default-desc` normalizes whitespace and is case-insensitive by default.
- Gzip decompression (`gunzipMaybe`) silently falls back to the raw buffer if decompression fails.
- Errors per URL are caught individually and recorded in the `error` field rather than aborting the run.
