# 🗺️ Sitemap Meta Extractor

A lightweight TypeScript CLI tool that parses any XML sitemap (or sitemap index) and extracts **meta titles** and **meta descriptions** for all listed URLs.

Built for SEO audits, site monitoring, and content validation.

---

## 🚀 Features

- Parses `.xml` and `.xml.gz` sitemaps (supports nested sitemap indexes)
- Extracts:
  - `<title>`
  - `<meta name="description">`
  - `<meta property="og:title">` / `<meta property="og:description">` (fallbacks)
- Handles HTTP status and errors
- Configurable concurrency, timeout, and output format (JSON or CSV)
- Works with local files **or remote sitemap URLs**

---

## 📦 Installation

```bash
pnpm install
