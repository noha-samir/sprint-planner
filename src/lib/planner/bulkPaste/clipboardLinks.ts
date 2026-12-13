/**
 * Clipboard link handling: decode clipboard HTML, detect links, normalise hrefs, and pull
 * ordered link cells out of HTML, RTF, Slack and plain-text clipboard formats.
 */
import type { ClipboardCell } from "./types";

export const looksLikeUrl = (value: string): boolean => /^https?:\/\//i.test(value.trim());

/**
 * Excel on Windows often copies HTML as quoted-printable (href=3D"https://...").
 */
export const decodeClipboardHtml = (html: string): string => {
  let decoded = html.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const start = decoded.indexOf("<!--StartFragment-->");
  const end = decoded.indexOf("<!--EndFragment-->");
  if (start >= 0 && end > start) {
    decoded = decoded.slice(start + "<!--StartFragment-->".length, end);
  }

  return decoded
    .replace(/=\n/g, "")
    .replace(/=3D/gi, "=")
    .replace(/=22/g, '"')
    .replace(/=27/g, "'")
    .replace(/=20/g, " ")
    .replace(/=09/g, "\t")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");
};

/** Whether clipboard HTML holds an anchor, an href, a link data attribute or any http(s) URL. */
export const clipboardHtmlContainsLinks = (html: string): boolean => {
  const decoded = decodeClipboardHtml(html);
  return (
    /<a\b/i.test(decoded) ||
    /\bhref\s*=/i.test(decoded) ||
    /\bHRef\s*=/i.test(decoded) ||
    /data-stringify-link/i.test(decoded) ||
    /data-sheets-value/i.test(decoded) ||
    /https?:\/\//i.test(decoded)
  );
};

const clipboardRtfContainsLinks = (rtf: string): boolean => /HYPERLINK\s+"/i.test(rtf);

/** Whether plain text holds a `<url|label>` link or a Markdown `[label](url)` link. */
export const clipboardPlainTextContainsLinks = (plainText: string): boolean =>
  /<https?:\/\/[^>|]+(?:\|[^>]+)?>/i.test(plainText) ||
  /\[[^\]]+\]\(https?:\/\/[^)]+\)/.test(plainText);

/** Whether any of the clipboard HTML, plain text or RTF holds a link. */
export const clipboardContainsLinks = (html: string, plainText: string, rtf = ""): boolean =>
  clipboardHtmlContainsLinks(html) ||
  clipboardPlainTextContainsLinks(plainText) ||
  clipboardRtfContainsLinks(rtf);

export const parseSlackPlainTextCell = (raw: string): ClipboardCell => {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { text: "", href: null };
  }

  const slackWithLabel = trimmed.match(/^<((?:https?:\/\/)[^|>]+)\|([^>]+)>$/i);
  if (slackWithLabel) {
    return {
      text: slackWithLabel[2].trim(),
      href: normalizeClipboardHref(slackWithLabel[1]),
    };
  }

  const slackBareUrl = trimmed.match(/^<((?:https?:\/\/)[^>]+)>$/i);
  if (slackBareUrl) {
    const href = normalizeClipboardHref(slackBareUrl[1]);
    return {
      text: href ?? trimmed,
      href,
    };
  }

  const markdownLink = trimmed.match(/^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/i);
  if (markdownLink) {
    return {
      text: markdownLink[1].trim(),
      href: normalizeClipboardHref(markdownLink[2]),
    };
  }

  const embeddedSlack = trimmed.match(/<((?:https?:\/\/)[^|>]+)\|([^>]+)>/i);
  if (embeddedSlack) {
    return {
      text: embeddedSlack[2].trim(),
      href: normalizeClipboardHref(embeddedSlack[1]),
    };
  }

  const embeddedMarkdown = trimmed.match(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/i);
  if (embeddedMarkdown) {
    return {
      text: embeddedMarkdown[1].trim(),
      href: normalizeClipboardHref(embeddedMarkdown[2]),
    };
  }

  if (looksLikeUrl(trimmed)) {
    return { text: trimmed, href: trimmed };
  }

  return { text: trimmed, href: null };
};

const unwrapClipboardHref = (href: string): string => {
  try {
    const url = new URL(href);
    const nested = url.searchParams.get("url") ?? url.searchParams.get("u");
    if (nested) {
      const decoded = decodeURIComponent(nested);
      if (looksLikeUrl(decoded)) {
        return decoded;
      }
    }
  } catch {
    // keep original href
  }
  return href;
};

const normalizeClipboardHref = (raw: string | null | undefined): string | null => {
  if (!raw) {
    return null;
  }
  const href = unwrapClipboardHref(raw.trim().replace(/&amp;/g, "&"));
  if (!href || href.startsWith("#") || /^javascript:/i.test(href)) {
    return null;
  }
  return looksLikeUrl(href) ? href : null;
};

const parseGoogleSheetsHref = (cell: Element): string | null => {
  const raw =
    cell.getAttribute("data-sheets-value") ??
    cell.querySelector("[data-sheets-value]")?.getAttribute("data-sheets-value");
  if (!raw) {
    return null;
  }

  try {
    const parsed = JSON.parse(raw.replace(/&quot;/g, '"')) as Record<string, unknown>;
    const candidate = parsed["2"];
    return typeof candidate === "string" ? normalizeClipboardHref(candidate) : null;
  } catch {
    return null;
  }
};

export const extractCellFromHtmlElement = (cell: Element): ClipboardCell => {
  const slackLink = cell.getAttribute("data-stringify-link");
  const directHref = normalizeClipboardHref(slackLink);
  if (directHref) {
    return {
      text: (cell.textContent ?? "").trim(),
      href: directHref,
    };
  }

  const anchor = cell.querySelector("a[href], [data-stringify-link]");
  const anchorSlackLink = anchor?.getAttribute("data-stringify-link");
  const anchorHref = normalizeClipboardHref(anchorSlackLink ?? anchor?.getAttribute("href"));
  if (anchor && anchorHref) {
    return {
      text: (anchor.textContent ?? "").trim(),
      href: anchorHref,
    };
  }

  const sheetsHref = parseGoogleSheetsHref(cell);
  const text = (cell.textContent ?? "").trim();
  return {
    text,
    href: sheetsHref,
  };
};

export const extractAnchorsWithRegex = (html: string): ClipboardCell[] => {
  const anchors: ClipboardCell[] = [];
  const stringifyPattern = /<[^>]*\bdata-stringify-link\s*=\s*"([^"]*)"[^>]*>([^<]*)</gi;
  let stringifyMatch = stringifyPattern.exec(html);
  while (stringifyMatch) {
    const href = normalizeClipboardHref(stringifyMatch[1]);
    const text = stringifyMatch[2].replace(/<[^>]+>/g, "").trim();
    if (href) {
      anchors.push({ text, href });
    }
    stringifyMatch = stringifyPattern.exec(html);
  }
  if (anchors.length > 0) {
    return anchors;
  }

  const patterns = [
    /<a\b[^>]*\bhref\s*=\s*"([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi,
    /<a\b[^>]*\bhref\s*=\s*'([^']*)'[^>]*>([\s\S]*?)<\/a>/gi,
    /<a\b[^>]*\bhref\s*=\s*([^\s>]+)[^>]*>([\s\S]*?)<\/a>/gi,
    /<[^>]*\bHRef\s*=\s*"([^"]*)"[^>]*>([^<]*)</gi,
  ];

  for (const pattern of patterns) {
    let match = pattern.exec(html);
    while (match) {
      const href = normalizeClipboardHref(match[1]);
      const text = match[2].replace(/<[^>]+>/g, "").trim();
      if (href) {
        anchors.push({ text, href });
      }
      match = pattern.exec(html);
    }
    if (anchors.length > 0) {
      return anchors;
    }
  }

  return anchors;
};

const extractHttpsUrlsInOrder = (html: string): string[] => {
  const urls: string[] = [];
  const pattern = /https?:\/\/[^\s"'<>)]+/gi;
  let match = pattern.exec(html);
  while (match) {
    const href = normalizeClipboardHref(match[0]);
    if (href) {
      urls.push(href);
    }
    match = pattern.exec(html);
  }
  return urls;
};

const parseGoogleSheetsHrefFromHtml = (html: string): ClipboardCell[] => {
  const cells: ClipboardCell[] = [];
  const pattern = /data-sheets-value="([^"]+)"[^>]*>([^<]*)/gi;
  let match = pattern.exec(html);
  while (match) {
    try {
      const parsed = JSON.parse(match[1].replace(/&quot;/g, '"')) as Record<string, unknown>;
      const href = typeof parsed["2"] === "string" ? normalizeClipboardHref(parsed["2"]) : null;
      const text = match[2].trim();
      if (href) {
        cells.push({ text, href });
      }
    } catch {
      // ignore malformed metadata
    }
    match = pattern.exec(html);
  }
  return cells;
};

export const extractOrderedAnchors = (html: string): ClipboardCell[] => {
  const trimmed = decodeClipboardHtml(html);
  if (!trimmed) {
    return [];
  }

  if (typeof DOMParser !== "undefined") {
    const parser = new DOMParser();
    const doc = parser.parseFromString(trimmed, "text/html");
    const anchors: ClipboardCell[] = [];
    const seen = new Set<string>();

    const pushAnchor = (text: string, href: string | null) => {
      if (!href) {
        return;
      }
      const key = `${href}\0${text}`;
      if (seen.has(key)) {
        return;
      }
      seen.add(key);
      anchors.push({ text, href });
    };

    doc.querySelectorAll("a[href], [data-stringify-link]").forEach((element) => {
      const slackLink = element.getAttribute("data-stringify-link");
      const href = normalizeClipboardHref(slackLink ?? element.getAttribute("href"));
      pushAnchor((element.textContent ?? "").trim(), href);
    });

    if (anchors.length > 0) {
      return anchors;
    }

    doc.querySelectorAll("td, th").forEach((cell) => {
      const parsed = extractCellFromHtmlElement(cell);
      if (parsed.href) {
        pushAnchor(parsed.text, parsed.href);
      }
    });

    if (anchors.length > 0) {
      return anchors;
    }
  }

  const regexAnchors = extractAnchorsWithRegex(trimmed);
  if (regexAnchors.length > 0) {
    return regexAnchors;
  }

  return parseGoogleSheetsHrefFromHtml(trimmed);
};

export const parseSlackTextyLinks = (raw: string): ClipboardCell[] => {
  const trimmed = raw.trim();
  if (!trimmed) {
    return [];
  }

  try {
    const parsed = JSON.parse(trimmed) as {
      ops?: Array<{ insert?: string | Record<string, unknown>; attributes?: { link?: string } }>;
    };
    const ops = parsed.ops;
    if (!Array.isArray(ops)) {
      return [];
    }

    const cells: ClipboardCell[] = [];
    let lineText = "";
    let lineHref: string | null = null;

    const flushLine = () => {
      const text = lineText.trim();
      if (text || lineHref) {
        cells.push({ text, href: lineHref });
      }
      lineText = "";
      lineHref = null;
    };

    ops.forEach((op) => {
      if (typeof op.insert !== "string") {
        flushLine();
        return;
      }

      const href = op.attributes?.link ? normalizeClipboardHref(op.attributes.link) : null;
      const parts = op.insert.split("\n");
      parts.forEach((part, index) => {
        if (href) {
          lineHref = href;
        }
        lineText += part;
        if (index < parts.length - 1) {
          flushLine();
        }
      });
    });

    flushLine();
    return cells.filter((cell) => cell.text || cell.href);
  } catch {
    return [];
  }
};

export const parseRtfHyperlinks = (rtf: string): ClipboardCell[] => {
  const trimmed = rtf.trim();
  if (!trimmed) {
    return [];
  }

  const urls: string[] = [];
  const urlPattern = /HYPERLINK\s+"([^"]+)"/gi;
  let urlMatch = urlPattern.exec(trimmed);
  while (urlMatch) {
    const href = normalizeClipboardHref(urlMatch[1]);
    if (href) {
      urls.push(href);
    }
    urlMatch = urlPattern.exec(trimmed);
  }

  if (urls.length === 0) {
    return [];
  }

  const texts: string[] = [];
  const textPattern = /\\fldrslt\s+([^}\\]+)/gi;
  let textMatch = textPattern.exec(trimmed);
  while (textMatch) {
    texts.push(textMatch[1].replace(/\\'[0-9a-f]{2}/gi, "").trim());
    textMatch = textPattern.exec(trimmed);
  }

  return urls.map((href, index) => ({
    text: texts[index] ?? "",
    href,
  }));
};

const isLikelyStoryUrl = (url: string): boolean => {
  const lower = url.toLowerCase();
  if (/\.(png|jpe?g|gif|svg|webp|ico|css|js|woff2?)(\?|$)/.test(lower)) {
    return false;
  }
  if (lower.includes("fonts.googleapis.com") || lower.includes("slack-edge.com/css")) {
    return false;
  }
  return true;
};

export const extractStoryUrlsInOrder = (html: string, anchors: ClipboardCell[]): string[] => {
  const fromAnchors = anchors.map((anchor) => anchor.href).filter((href): href is string => Boolean(href));
  if (fromAnchors.length > 0) {
    return fromAnchors;
  }

  return extractHttpsUrlsInOrder(html).filter(isLikelyStoryUrl);
};

/**
 * Read the HTML, plain text, RTF and chat-app link formats from a paste event.
 * Falls back to any clipboard type whose name matches when the standard type is empty.
 */
export const readClipboardPayload = (clipboardData: DataTransfer) => {
  let html = clipboardData.getData("text/html");
  const plain = clipboardData.getData("text/plain");
  let rtf = clipboardData.getData("text/rtf");
  let slackTexty = clipboardData.getData("slack/texty");

  clipboardData.types.forEach((type) => {
    const lower = type.toLowerCase();
    if (!html && lower.includes("html")) {
      html = clipboardData.getData(type);
    }
    if (!rtf && lower.includes("rtf")) {
      rtf = clipboardData.getData(type);
    }
    if (!slackTexty && (lower.includes("slack") || lower.includes("texty"))) {
      slackTexty = clipboardData.getData(type);
    }
  });

  return { html, plain, rtf, slackTexty };
};
