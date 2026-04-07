import { XMLParser } from "fast-xml-parser";
import * as zlib from "zlib";
import * as fs from "fs";
import * as path from "path";
import pLimit from "p-limit";
import * as cheerio from "cheerio";
import { fetch } from "undici";

const TITLE_MAX = 60;
const DESC_MAX = 160;

type UrlRecord = {
  url: string;
  title: string | null;
  description: string | null;
  status: number | null;
  isEmptyDescription: boolean;
  isDefaultDescription: boolean;
  titleLength: number | null;
  descriptionLength: number | null;
  titleOverBy: number;
  descriptionOverBy: number;
  error?: string;
};

type CliOptions = {
  format: "json" | "csv";
  concurrency: number;
  out?: string;
  timeoutMs: number;
  userAgent: string;
  defaultDesc?: string;
  onlyProblematic: boolean;
  caseSensitive: boolean;
  exclude: string[];
  onlyOverLength: number | null;
};

const DEFAULTS: CliOptions = {
  format: "json",
  concurrency: 8,
  timeoutMs: 15000,
  userAgent:
    "MetaExtractorBot/1.0 (+https://example.com; contact: webmaster@example.com)",
  onlyProblematic: false,
  caseSensitive: false,
  exclude: [],
  onlyOverLength: null,
};

function isUrl(input: string): boolean {
  try {
    new URL(input);
    return true;
  } catch {
    return false;
  }
}

async function readInput(source: string): Promise<Buffer> {
  if (isUrl(source)) {
    const res = await fetch(source, {
      headers: { "User-Agent": DEFAULTS.userAgent, Accept: "*/*" },
    });
    if (!res.ok) {
      throw new Error(
        `Failed to fetch sitemap: ${res.status} ${res.statusText}`,
      );
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (source.endsWith(".gz")) {
      return gunzipMaybe(buf);
    }
    return buf;
  } else {
    const buf = await fs.promises.readFile(path.resolve(source));
    if (source.endsWith(".gz") || source.endsWith(".xml.gz")) {
      return gunzipMaybe(buf);
    }
    return buf;
  }
}

function gunzipMaybe(buf: Buffer): Buffer {
  try {
    return zlib.gunzipSync(buf);
  } catch {
    return buf;
  }
}

function normalizeToArray<T>(val: T | T[] | undefined): T[] {
  if (val === undefined || val === null) return [];
  return Array.isArray(val) ? val : [val];
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  allowBooleanAttributes: true,
});

async function parseSitemap(source: string): Promise<string[]> {
  const content = (await readInput(source)).toString("utf8");
  const xml = parser.parse(content);

  if (xml.sitemapindex) {
    const entries = normalizeToArray(xml.sitemapindex.sitemap);
    const locs = entries.map((e: any) => e.loc).filter(Boolean) as string[];
    const all: string[] = [];
    for (const loc of locs) {
      const nested = await parseSitemap(loc);
      all.push(...nested);
    }
    return Array.from(new Set(all));
  } else if (xml.urlset) {
    const urls = normalizeToArray(xml.urlset.url);
    const locs = urls.map((u: any) => u.loc).filter(Boolean) as string[];
    return Array.from(new Set(locs));
  } else {
    const maybeUrls = normalizeToArray(xml.url?.loc);
    if (maybeUrls.length) return maybeUrls as string[];
    throw new Error("Unrecognized sitemap format.");
  }
}

function withTimeout<T>(p: Promise<T>, ms: number, tag: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(
      () => reject(new Error(`Timeout after ${ms}ms: ${tag}`)),
      ms,
    );
    p.then((v) => {
      clearTimeout(t);
      resolve(v);
    }).catch((e) => {
      clearTimeout(t);
      reject(e);
    });
  });
}

async function fetchHtml(
  url: string,
  opts: CliOptions,
): Promise<{ status: number; html: string }> {
  const res = await withTimeout(
    fetch(url, {
      headers: {
        "User-Agent": opts.userAgent,
        Accept:
          "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      },
    }),
    opts.timeoutMs,
    `GET ${url}`,
  );
  const status = res.status;
  const html = await res.text();
  return { status, html };
}

function extractMeta(html: string): {
  title: string | null;
  description: string | null;
} {
  const $ = cheerio.load(html);

  const title =
    ($("head > title").first().text() || "").trim() ||
    ($('meta[property="og:title"]').attr("content") || "").trim() ||
    null;

  const description =
    ($('meta[name="description"]').attr("content") || "").trim() ||
    ($('meta[name="Description"]').attr("content") || "").trim() ||
    ($('meta[property="og:description"]').attr("content") || "").trim() ||
    null;

  return { title, description };
}

function norm(s: string, caseSensitive: boolean): string {
  const collapsed = s.replace(/\s+/g, " ").trim();
  return caseSensitive ? collapsed : collapsed.toLowerCase();
}

function toCSV(rows: UrlRecord[]): string {
  const esc = (s: any) =>
    s == null
      ? ""
      : `"${String(s).replace(/"/g, '""').replace(/\r?\n/g, " ")}"`;
  const header = [
    "url",
    "status",
    "title",
    "description",
    "isEmptyDescription",
    "isDefaultDescription",
    "titleLength",
    "descriptionLength",
    "titleOverBy",
    "descriptionOverBy",
    "error",
  ]
    .map(esc)
    .join(",");
  const lines = rows.map((r) =>
    [
      r.url,
      r.status,
      r.title,
      r.description,
      r.isEmptyDescription,
      r.isDefaultDescription,
      r.titleLength,
      r.descriptionLength,
      r.titleOverBy,
      r.descriptionOverBy,
      r.error ?? "",
    ]
      .map(esc)
      .join(","),
  );
  return [header, ...lines].join("\n");
}

function parseArgs(argv: string[]): { sitemap: string; options: CliOptions } {
  const [, , sitemap, ...rest] = argv;
  if (!sitemap) {
    console.error(
      "Usage: pnpm meta <sitemap-url-or-file> [options]\n\n" +
        "Options:\n" +
        "  --format, -f <json|csv>\n" +
        "  --concurrency, -c <n>\n" +
        "  --out, -o <file>\n" +
        "  --timeout <ms>\n" +
        "  --ua <userAgent>\n" +
        "  --default-desc <text>\n" +
        "  --only-problematic\n" +
        "  --case-sensitive\n" +
        "  --exclude <url-prefix> (can be repeated)\n" +
        "  --only-over-length [n]  (show only URLs where title or description exceeds limit by more than n chars; default 0)",
    );
    process.exit(1);
  }

  const opts: CliOptions = { ...DEFAULTS };
  for (let i = 0; i < rest.length; i++) {
    const key = rest[i];
    const val = rest[i + 1];
    switch (key) {
      case "--format":
      case "-f":
        if (val === "json" || val === "csv") opts.format = val;
        i++;
        break;
      case "--concurrency":
      case "-c":
        opts.concurrency = Math.max(1, Number(val || "8"));
        i++;
        break;
      case "--out":
      case "-o":
        opts.out = val;
        i++;
        break;
      case "--timeout":
        opts.timeoutMs = Math.max(1000, Number(val || "15000"));
        i++;
        break;
      case "--ua":
        opts.userAgent = val;
        i++;
        break;
      case "--default-desc":
        opts.defaultDesc = val ?? "";
        i++;
        break;
      case "--only-problematic":
        opts.onlyProblematic = true;
        break;
      case "--case-sensitive":
        opts.caseSensitive = true;
        break;
      case "--exclude":
        if (val) opts.exclude.push(val);
        i++;
        break;
      case "--only-over-length": {
        const n = Number(val);
        if (!isNaN(n) && val !== undefined && val !== "") {
          opts.onlyOverLength = Math.max(0, n);
          i++;
        } else {
          opts.onlyOverLength = 0;
        }
        break;
      }
      default:
        // ignore unknown
        break;
    }
  }

  return { sitemap, options: opts };
}

async function main() {
  const { sitemap, options } = parseArgs(process.argv);

  const urls = await parseSitemap(sitemap);
  if (urls.length === 0) throw new Error("No URLs found in sitemap.");

  // EXCLUSION FILTER
  const filteredUrls = options.exclude.length
    ? urls.filter((u) => !options.exclude.some((ex) => u.startsWith(ex)))
    : urls;

  console.error(
    `Found ${urls.length} URLs, excluding ${urls.length - filteredUrls.length} by prefix.`,
  );

  const limit = pLimit(options.concurrency);
  const tasks = filteredUrls.map((url) =>
    limit(async (): Promise<UrlRecord> => {
      try {
        const { status, html } = await fetchHtml(url, options);
        const { title, description } = extractMeta(html);

        const isEmptyDescription = (description ?? "").trim().length === 0;

        let isDefaultDescription = false;
        if (options.defaultDesc != null && options.defaultDesc !== "") {
          const d = description ?? "";
          isDefaultDescription =
            norm(d, options.caseSensitive) ===
            norm(options.defaultDesc, options.caseSensitive);
        }

        const titleLength = title != null ? title.length : null;
        const descriptionLength = description != null ? description.length : null;
        const titleOverBy = titleLength != null ? Math.max(0, titleLength - TITLE_MAX) : 0;
        const descriptionOverBy = descriptionLength != null ? Math.max(0, descriptionLength - DESC_MAX) : 0;

        return {
          url,
          title,
          description,
          status,
          isEmptyDescription,
          isDefaultDescription,
          titleLength,
          descriptionLength,
          titleOverBy,
          descriptionOverBy,
        };
      } catch (err: any) {
        return {
          url,
          title: null,
          description: null,
          status: null,
          isEmptyDescription: true,
          isDefaultDescription: false,
          titleLength: null,
          descriptionLength: null,
          titleOverBy: 0,
          descriptionOverBy: 0,
          error: err?.message || String(err),
        };
      }
    }),
  );

  let results = await Promise.all(tasks);

  if (options.onlyProblematic) {
    results = results.filter(
      (r) => r.isEmptyDescription || r.isDefaultDescription,
    );
  }

  if (options.onlyOverLength !== null) {
    const threshold = options.onlyOverLength;
    results = results.filter(
      (r) => r.titleOverBy > threshold || r.descriptionOverBy > threshold,
    );
  }

  const output =
    options.format === "csv"
      ? toCSV(results)
      : JSON.stringify(results, null, 2);

  if (options.out) {
    await fs.promises.writeFile(options.out, output, "utf8");
    console.error(`Wrote ${results.length} records to ${options.out}`);
  } else {
    process.stdout.write(output + "\n");
  }
}

main().catch((e) => {
  console.error(e?.stack || e?.message || String(e));
  process.exit(1);
});
