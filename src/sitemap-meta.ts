import { XMLParser } from "fast-xml-parser";
import * as zlib from "zlib";
import * as fs from "fs";
import * as path from "path";
import pLimit from "p-limit";
import * as cheerio from "cheerio";
import { fetch } from "undici";

type UrlRecord = {
  url: string;
  title: string | null;
  description: string | null;
  status: number | null;
  error?: string;
};

type CliOptions = {
  format: "json" | "csv";
  concurrency: number;
  out?: string;
  timeoutMs: number;
  userAgent: string;
};

const DEFAULTS: CliOptions = {
  format: "json",
  concurrency: 8,
  timeoutMs: 15000,
  userAgent:
    "MetaExtractorBot/1.0 (+https://example.com; contact: webmaster@example.com)",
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
    // If server already gzipped via Content-Encoding, undici gives decompressed body.
    // We still handle .gz files served as binary.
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
    return buf; // not actually gzipped, return as-is
  }
}

function normalizeToArray<T>(val: T | T[] | undefined): T[] {
  if (val === undefined || val === null) return [];
  return Array.isArray(val) ? val : [val];
}

async function parseSitemap(source: string): Promise<string[]> {
  const content = (await readInput(source)).toString("utf8");
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "@_",
    allowBooleanAttributes: true,
  });
  const xml = parser.parse(content);

  // sitemapindex or urlset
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
    // try a lenient fallback if root contains url or sitemap properties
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
    // fallback to og:title
    ($('meta[property="og:title"]').attr("content") || "").trim() ||
    null;

  const description =
    ($('meta[name="description"]').attr("content") || "").trim() ||
    ($('meta[name="Description"]').attr("content") || "").trim() || // some sites
    ($('meta[property="og:description"]').attr("content") || "").trim() ||
    null;

  return { title, description };
}

function toCSV(rows: UrlRecord[]): string {
  const esc = (s: any) =>
    s == null
      ? ""
      : `"${String(s).replace(/"/g, '""').replace(/\r?\n/g, " ")}"`;
  const header = ["url", "status", "title", "description", "error"]
    .map(esc)
    .join(",");
  const lines = rows.map((r) =>
    [r.url, r.status, r.title, r.description, r.error ?? ""].map(esc).join(","),
  );
  return [header, ...lines].join("\n");
}

function parseArgs(argv: string[]): { sitemap: string; options: CliOptions } {
  const [, , sitemap, ...rest] = argv;
  if (!sitemap) {
    console.error(
      "Usage: ts-node sitemap-meta.ts <sitemap-url-or-file> [--format json|csv] [-f json|csv] [-c concurrency] [--out file] [--timeout ms] [--ua userAgent]",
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
      default:
        // ignore unrecognized flags
        break;
    }
  }

  return { sitemap, options: opts };
}

async function main() {
  const { sitemap, options } = parseArgs(process.argv);

  // 1) Collect all URLs from sitemap (handles nested indexes)
  const urls = await parseSitemap(sitemap);
  if (urls.length === 0) {
    throw new Error("No URLs found in sitemap.");
  }

  // 2) Crawl with concurrency
  const limit = pLimit(options.concurrency);
  const tasks = urls.map((url) =>
    limit(async (): Promise<UrlRecord> => {
      try {
        const { status, html } = await fetchHtml(url, options);
        const { title, description } = extractMeta(html);
        return { url, title, description, status };
      } catch (err: any) {
        return {
          url,
          title: null,
          description: null,
          status: null,
          error: err?.message || String(err),
        };
      }
    }),
  );

  const results = await Promise.all(tasks);

  // 3) Output
  const output =
    options.format === "csv"
      ? toCSV(results)
      : JSON.stringify(results, null, 2);

  if (options.out) {
    await fs.promises.writeFile(options.out, output, "utf8");
    console.error(`Wrote ${results.length} records to ${options.out}`);
  } else {
    // stdout
    process.stdout.write(output + "\n");
  }
}

main().catch((e) => {
  console.error(e?.stack || e?.message || String(e));
  process.exit(1);
});
