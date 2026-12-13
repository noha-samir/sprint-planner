/**
 * Clipboard table building: turn a paste (plain text, HTML table or HTML blocks) into a grid of
 * cells and fill in missing links from the other clipboard formats.
 */
import type { ClipboardCell } from "./types";
import {
  decodeClipboardHtml,
  extractAnchorsWithRegex,
  extractCellFromHtmlElement,
  extractOrderedAnchors,
  extractStoryUrlsInOrder,
  parseRtfHyperlinks,
  parseSlackPlainTextCell,
  parseSlackTextyLinks,
} from "./clipboardLinks";

const buildPlainClipboardGrid = (plainText: string): ClipboardCell[][] => {
  const normalized = plainText.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
  if (!normalized) {
    return [];
  }

  return normalized.split("\n").map((line) => line.split("\t").map((text) => parseSlackPlainTextCell(text)));
};

const enrichPlainGridWithUrls = (plainGrid: ClipboardCell[][], urls: string[]): ClipboardCell[][] => {
  if (plainGrid.length === 0 || urls.length === 0) {
    return plainGrid;
  }

  let urlIndex = 0;
  return plainGrid.map((row) =>
    row.map((cell) => {
      if (cell.href || !cell.text || urlIndex >= urls.length) {
        return cell;
      }
      const href = urls[urlIndex];
      urlIndex += 1;
      return { ...cell, href };
    }),
  );
};

const enrichPlainGridWithAnchors = (
  plainGrid: ClipboardCell[][],
  anchors: ClipboardCell[],
): ClipboardCell[][] => {
  if (plainGrid.length === 0 || anchors.length === 0) {
    return plainGrid;
  }

  const isSingleColumn = plainGrid.every((row) => row.length === 1);
  if (isSingleColumn && anchors.length === plainGrid.length) {
    return plainGrid.map((row, index) => {
      const cell = row[0] ?? { text: "", href: null };
      const anchor = anchors[index];
      if (!anchor) {
        return row;
      }
      return [
        {
          text: cell.text || anchor.text,
          href: anchor.href ?? cell.href,
        },
      ];
    });
  }

  const flatPlain = plainGrid.flat();
  const flatWithText = flatPlain.filter((cell) => cell.text.length > 0);
  if (anchors.length === flatPlain.length || anchors.length === flatWithText.length) {
    let anchorIndex = 0;
    return plainGrid.map((row) =>
      row.map((cell) => {
        if (!cell.text) {
          return cell;
        }
        const anchor = anchors[anchorIndex];
        anchorIndex += 1;
        return {
          text: cell.text || anchor?.text || "",
          href: anchor?.href ?? cell.href,
        };
      }),
    );
  }

  return plainGrid.map((row) =>
    row.map((cell) => {
      const anchor = anchors.find(
        (item) =>
          item.text === cell.text ||
          (cell.text.length > 0 && item.text.includes(cell.text)) ||
          (item.text.length > 0 && cell.text.includes(item.text)),
      );
      if (!anchor) {
        return cell;
      }
      return {
        text: cell.text || anchor.text,
        href: anchor.href ?? cell.href,
      };
    }),
  );
};

const mergeClipboardGrids = (plainGrid: ClipboardCell[][], htmlGrid: ClipboardCell[][]): ClipboardCell[][] => {
  const maxRows = Math.max(plainGrid.length, htmlGrid.length);
  const merged: ClipboardCell[][] = [];

  for (let rowIndex = 0; rowIndex < maxRows; rowIndex += 1) {
    const plainRow = plainGrid[rowIndex] ?? [];
    const htmlRow = htmlGrid[rowIndex] ?? [];
    const maxCols = Math.max(plainRow.length, htmlRow.length, 1);
    const row: ClipboardCell[] = [];

    for (let colIndex = 0; colIndex < maxCols; colIndex += 1) {
      const plainCell = plainRow[colIndex] ?? { text: "", href: null };
      const htmlCell = htmlRow[colIndex] ?? { text: "", href: null };
      row.push({
        text: plainCell.text || htmlCell.text,
        href: htmlCell.href ?? plainCell.href,
      });
    }

    merged.push(row);
  }

  return merged;
};

/**
 * Build a grid of cells (text plus link) from every clipboard format.
 * Starts from the plain-text grid, merges in the HTML grid, then fills missing links
 * from HTML anchors, RTF hyperlinks, chat-app links and, last, bare URLs in order.
 */
export const parseClipboardTable = (
  html: string,
  plainText: string,
  rtf = "",
  slackTexty = "",
): ClipboardCell[][] => {
  const decodedHtml = decodeClipboardHtml(html);
  const plainGrid = buildPlainClipboardGrid(plainText);
  const htmlGridFromTable = parseHtmlClipboardTable(decodedHtml);
  const htmlGrid = htmlGridFromTable.length > 0 ? htmlGridFromTable : parseHtmlBlockGrid(decodedHtml);
  const anchors = extractOrderedAnchors(decodedHtml);
  const rtfAnchors = parseRtfHyperlinks(rtf);
  const slackAnchors = parseSlackTextyLinks(slackTexty);

  let merged =
    htmlGrid.length > 0 ? mergeClipboardGrids(plainGrid, htmlGrid) : plainGrid.map((row) => [...row]);

  const anchorSources = [...anchors, ...rtfAnchors, ...slackAnchors];
  if (anchorSources.length > 0) {
    merged = enrichPlainGridWithAnchors(merged, anchorSources);
  }

  const missingLinks = merged.some((row) => row.some((cell) => cell.text && !cell.href));
  if (missingLinks) {
    const urls = extractStoryUrlsInOrder(decodedHtml, anchorSources);
    if (urls.length > 0) {
      merged = enrichPlainGridWithUrls(merged, urls);
    }
  }

  return merged.length > 0 ? merged : plainGrid;
};

/** Number of rows whose first cell has text but no link. */
export const countClipboardRowsMissingLinks = (table: ClipboardCell[][]): number =>
  table.filter((row) => {
    const storyCell = row[0];
    return Boolean(storyCell?.text?.trim()) && !storyCell?.href;
  }).length;

const parseHtmlBlockGrid = (html: string): ClipboardCell[][] => {
  const trimmed = html.trim();
  if (!trimmed) {
    return [];
  }

  const chunks = trimmed
    .split(/<br\s*\/?>/gi)
    .flatMap((chunk) => chunk.split(/<\/(?:p|div|li|tr|h\d)>/gi))
    .map((chunk) => chunk.trim())
    .filter(Boolean);

  if (chunks.length === 0) {
    return [];
  }

  const rows = chunks
    .flatMap((chunk) => {
      const anchors = extractAnchorsWithRegex(chunk);
      if (anchors.length > 0) {
        return anchors.map((anchor) => [anchor]);
      }
      const text = chunk.replace(/<[^>]+>/g, "").trim();
      return text ? [[{ text, href: null as string | null }]] : [];
    })
    .filter((row) => row.length > 0);

  return rows;
};

const parseHtmlClipboardTable = (html: string): ClipboardCell[][] => {
  const trimmed = html.trim();
  if (!trimmed || typeof DOMParser === "undefined") {
    return [];
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(trimmed, "text/html");
  const tables = [...doc.querySelectorAll("table")];
  if (tables.length === 0) {
    return [];
  }

  const table = tables.reduce((best, candidate) => {
    const bestRows = best.querySelectorAll("tr").length;
    const candidateRows = candidate.querySelectorAll("tr").length;
    return candidateRows > bestRows ? candidate : best;
  });

  const rows: ClipboardCell[][] = [];
  table.querySelectorAll("tr").forEach((row) => {
    const cells: ClipboardCell[] = [];
    row.querySelectorAll("td, th").forEach((cell) => {
      cells.push(extractCellFromHtmlElement(cell));
    });
    if (cells.length > 0) {
      rows.push(cells);
    }
  });

  return rows;
};
