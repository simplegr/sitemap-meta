# 🗺️ Sitemap Meta Extractor

A powerful **TypeScript CLI tool** that parses any XML sitemap (or sitemap index) and extracts:

- `<title>`
- `<meta name="description">`
- `<meta property="og:title">`
- `<meta property="og:description">`

It supports **gzipped sitemaps**, nested indexes, and SEO health checks such as detecting **empty**, **default**, or **over-length** meta titles and descriptions.

---

## 🚀 Features

✅ Parse `.xml` and `.xml.gz` sitemaps (including nested sitemap indexes)
✅ Extract titles and descriptions (standard + Open Graph fallbacks)
✅ Detect **empty** or **default** meta descriptions
✅ Report **character length** of title and description, with how many chars exceed SEO limits (60 / 160)
✅ Optionally **filter results** to only problematic or over-length pages
✅ Exclude URLs via prefix matching (e.g., skip `/blog` or `/test`)
✅ Adjustable concurrency, timeout, and output format (JSON or CSV)
✅ Works with remote URLs **or local files**

---

## 📦 Installation

```bash
pnpm install
```

## ⚙️ CLI Options

| Option | Alias | Type | Description | Default |
|--------|--------|------|--------------|----------|
| `--format <json|csv>` | `-f` | string | Output format (JSON or CSV) | `json` |
| `--concurrency <n>` | `-c` | number | Number of concurrent HTTP requests when crawling pages | `8` |
| `--timeout <ms>` |  | number | Timeout (in milliseconds) for each page fetch | `15000` |
| `--out <file>` | `-o` | string | Write the output to a file (instead of printing to stdout) | — |
| `--ua <userAgent>` |  | string | Custom HTTP User-Agent for fetching pages | `MetaExtractorBot/1.0` |
| `--default-desc "<text>"` |  | string | The “default” meta description used on your site. Any page with this exact text will be marked as `isDefaultDescription: true`. | — |
| `--only-problematic` |  | flag | Show only URLs with **empty** or **default** meta descriptions. | `false` |
| `--only-over-length [n]` |  | number | Show only URLs where title or description exceeds the SEO length limit by more than `n` characters. Omit `n` (or set to `0`) to include any overrun. | — |
| `--case-sensitive` |  | flag | Makes comparison with `--default-desc` **case-sensitive** (whitespace is still normalized). | `false` |
| `--exclude "<url-prefix>"` |  | string (repeatable) | Exclude any URL that **starts with** this prefix. Can be provided multiple times. | — |
| `--help` |  | flag | Prints usage information. | — |

---

## 🧩 Usage Examples

### 🟢 1. Quick start — Basic metadata extraction
```bash
pnpm meta https://example.com/sitemap.xml
```

### 🟡 2. Output to CSV file
```bash
pnpm meta https://example.com/sitemap.xml -f csv -o meta.csv
```

### 🔵 3. Check for empty or default meta descriptions
```bash
pnpm meta https://example.com/sitemap.xml --default-desc "This is the default site description." --only-problematic
```

### 🔴 4. Exclude certain URLs by prefix
```bash
pnpm meta https://example.com/sitemap.xml --exclude "https://example.com/blog" --exclude "https://example.com/test"
```

### 🟣 5. Increase concurrency and timeout for large sites
```bash
pnpm meta https://example.com/sitemap.xml -c 15 --timeout 25000
```

### 🔵 6. Report pages with over-length title or description
```bash
# Any overrun (title > 60 or description > 160)
pnpm meta https://example.com/sitemap.xml --only-over-length

# Only flag pages that exceed the limit by more than 10 chars
pnpm meta https://example.com/sitemap.xml --only-over-length 10 -f csv -o over-length.csv
```

### 🟤 7. Combine all features for a full SEO health check
```bash
pnpm meta https://example.com/sitemap.xml --default-desc "Default website description" --only-problematic --exclude "https://example.com/dev" --exclude "https://example.com/staging" --format csv --out issues.csv
```

### ⚪ 8. Use a local sitemap file
```bash
pnpm meta ./sitemaps/sitemap.xml.gz --format csv --out report.csv
```

### 🟠 9. Custom User-Agent for crawling
```bash
pnpm meta https://example.com/sitemap.xml --ua "MySEOChecker/1.0 (+https://mycompany.com)"
```

### 🟤 10. Pipe JSON output to another command
```bash
pnpm meta https://example.com/sitemap.xml | jq '.[] | select(.isEmptyDescription == true)'
```

### 🧪 11. Run on multiple sitemaps sequentially
```bash
pnpm meta https://example.com/sitemap-main.xml -o main.json
pnpm meta https://example.com/sitemap-products.xml -o products.json
```

---

## 🧠 Notes

- Automatically handles `.gz` sitemaps.
- Nested `<sitemapindex>` elements are resolved recursively.
- Default description comparisons are **case-insensitive** unless `--case-sensitive` is specified.
- Exclusions are matched on **URL prefix** (simple string match).
- Use smaller concurrency for fragile sites (default `8`).
- Ideal for SEO audits and large-site metadata validation.
- SEO length limits: **title ≤ 60 chars**, **description ≤ 160 chars**. Every record includes `titleLength`, `descriptionLength`, `titleOverBy`, and `descriptionOverBy` fields.
- `--only-over-length` can be combined with `--only-problematic` to get a combined problem report.

---

## 🧪 Development

```bash
# Run directly
pnpm tsx src/sitemap-meta.ts <sitemap-url>

# Build for production
pnpm tsc
node dist/sitemap-meta.js <sitemap-url>
```

---

## License

MIT © 2025 — Built by [Simple Web Solutions](https://simplewebsolutions.com)
