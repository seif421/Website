// Helpers for cleaning and rendering product text imported from suppliers like Dropzawy.

export type DescriptionBlock =
  | { type: "heading"; text: string }
  | { type: "list"; items: string[] }
  | { type: "paragraph"; text: string };

/** Fix missing spaces after commas in prose (e.g. "comfort,durability,and") without touching numbers like "1,500". */
export function cleanSpacing(text: string): string {
  return text.replace(/,([A-Za-z\u0600-\u06FF])/g, ", $1").replace(/[ \t]{2,}/g, " ");
}

/** Strip raw Markdown syntax so plain-text summaries never show "**" or "###". */
export function stripMarkdown(text: string): string {
  return text
    .replace(/^#{1,6}\s*/gm, "")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/^[-*_]{3,}\s*$/gm, "")
    .replace(/\n{2,}/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Turn a clean summary without ever slicing through the middle of a word. */
export function cleanShortSummary(raw: string | null | undefined, maxLen = 220): string | null {
  if (!raw) return null;
  const cleaned = cleanSpacing(stripMarkdown(raw));
  if (!cleaned) return null;
  // Detect old Dropzawy 240-char hard-sliced summaries that end mid-word without punctuation.
  const looksHardSliced = raw.trim().length === 240 && !/[.!?؟…)]$/.test(cleaned);
  if (!looksHardSliced && cleaned.length <= maxLen) return cleaned;
  const limit = looksHardSliced ? Math.min(maxLen, cleaned.length - 1) : maxLen;
  const slice = cleaned.slice(0, limit);
  const lastSpace = slice.lastIndexOf(" ");
  const cut = (lastSpace > 40 ? slice.slice(0, lastSpace) : slice).replace(/[,;:\-–—]+$/, "").trim();
  return cut ? `${cut}…` : cleaned;
}

/** Clean up raw hyphenated slug titles imported from Dropzawy (e.g. "Standard-gm-06-gaming-headphone"). */
export function cleanImportedName(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const hyphenCount = (trimmed.match(/-/g) ?? []).length;
  const spaceCount = (trimmed.match(/\s+/g) ?? []).length;
  if (hyphenCount >= 3 && hyphenCount > spaceCount) {
    return trimmed
      .replace(/-\d+$/, "")
      .replace(/-/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/\b([a-z])([a-z]*)/g, (_, a: string, b: string) => a.toUpperCase() + b);
  }
  return trimmed;
}

/** Split inline **bold** segments safely for React rendering (no innerHTML). */
export function parseInlineBold(text: string): { text: string; bold: boolean }[] {
  const out: { text: string; bold: boolean }[] = [];
  const re = /\*\*(.+?)\*\*/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) out.push({ text: text.slice(last, m.index), bold: false });
    out.push({ text: m[1], bold: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), bold: false });
  return out;
}

/** Convert a product description with optional Markdown headings/bullets into structured blocks. */
export function parseDescriptionBlocks(raw: string): DescriptionBlock[] {
  const lines = cleanSpacing(raw)
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trim());

  const blocks: DescriptionBlock[] = [];
  let listBuf: string[] = [];

  const flushList = () => {
    if (listBuf.length) {
      blocks.push({ type: "list", items: listBuf });
      listBuf = [];
    }
  };

  for (const line of lines) {
    if (!line || /^[-*_]{3,}$/.test(line) || /^#{1,6}$/.test(line)) {
      flushList();
      continue;
    }
    const headingMatch = line.match(/^#{1,6}\s+(.+)$/);
    if (headingMatch) {
      flushList();
      const title = headingMatch[1].replace(/\*\*/g, "").trim();
      if (title) blocks.push({ type: "heading", text: title });
      continue;
    }
    // Standalone bold heading like "**Size Guide by Body Weight:**"
    const boldHeadingMatch = line.match(/^\*\*([^*]{2,80})\*\*:?$/);
    if (boldHeadingMatch) {
      flushList();
      blocks.push({ type: "heading", text: boldHeadingMatch[1].replace(/:$/, "").trim() });
      continue;
    }
    const bulletMatch = line.match(/^[-•*]\s+(.+)$/);
    if (bulletMatch) {
      listBuf.push(bulletMatch[1].trim());
      continue;
    }
    flushList();
    blocks.push({ type: "paragraph", text: line });
  }
  flushList();
  return blocks;
}
