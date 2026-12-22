export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function sanitizeUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (/^(https?:\/\/|mailto:)/i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

export function interpolateVariables(
  template: string,
  vars: Record<string, string | undefined>,
): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key: string) => {
    const val = vars[key];
    return typeof val === "string" ? val : "";
  });
}

function formatInlineHtml(rawText: string): string {
  const codeTokens: string[] = [];
  const withCodePlaceholders = rawText.replace(/`([^`\n]+)`/g, (_m, code: string) => {
    const idx = codeTokens.length;
    codeTokens.push(
      `<code style="background-color:#f1f3f5;padding:2px 6px;border-radius:4px;font-family:Menlo,Consolas,monospace;font-size:13px;">${escapeHtml(code)}</code>`,
    );
    return `\u0000CODE${idx}\u0000`;
  });

  const linkTokens: string[] = [];
  const withLinkPlaceholders = withCodePlaceholders.replace(
    /\[([^\]]+)\]\(([^)\s]+)\)/g,
    (_m, label: string, url: string) => {
      const safe = sanitizeUrl(url);
      const escapedLabel = escapeHtml(label);
      if (!safe) {
        return escapedLabel;
      }
      const idx = linkTokens.length;
      linkTokens.push(
        `<a href="${escapeHtml(safe)}" style="color:#F44336;text-decoration:underline;" target="_blank" rel="noopener noreferrer">${escapedLabel}</a>`,
      );
      return `\u0000LINK${idx}\u0000`;
    },
  );

  let escaped = escapeHtml(withLinkPlaceholders);

  // Bold (**text**)
  escaped = escaped.replace(
    /\*\*([^*\n]+)\*\*/g,
    '<strong style="font-weight:700;">$1</strong>',
  );
  // Italic (*text* or _text_)
  escaped = escaped.replace(/\*([^*\n]+)\*/g, "<em>$1</em>");
  escaped = escaped.replace(/(^|\s)_([^_\n]+)_(?=\s|$|[.,!?;:])/g, "$1<em>$2</em>");

  escaped = escaped.replace(/\u0000LINK(\d+)\u0000/g, (_m, i: string) => linkTokens[Number(i)] ?? "");
  escaped = escaped.replace(/\u0000CODE(\d+)\u0000/g, (_m, i: string) => codeTokens[Number(i)] ?? "");

  return escaped;
}

/**
 * Renders trusted/admin Markdown to safe, inline-styled email HTML.
 * Raw HTML tags in the input are always escaped to prevent XSS/HTML injection.
 */
export function renderMarkdownToHtml(markdown: string): string {
  const normalized = markdown.replace(/\r\n/g, "\n").trim();
  if (!normalized) return "";

  const lines = normalized.split("\n");
  const blocks: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith("```")) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push(
        `<pre style="background-color:#f1f3f5;padding:12px 14px;border-radius:8px;overflow-x:auto;font-family:Menlo,Consolas,monospace;font-size:13px;line-height:1.5;margin:0 0 16px 0;"><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`,
      );
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(
        '<hr style="border:none;border-top:1px solid #e5e7eb;margin:20px 0;" />',
      );
      i++;
      continue;
    }

    // Standalone CTA button syntax: [!button Label](https://...)
    const btnMatch = trimmed.match(/^\[!button\s+([^\]]+)\]\(([^)\s]+)\)$/i);
    if (btnMatch) {
      const safeUrl = sanitizeUrl(btnMatch[2]);
      if (safeUrl) {
        blocks.push(
          `<div style="margin:20px 0;"><a href="${escapeHtml(safeUrl)}" style="display:inline-block;background-color:#F44336;color:#ffffff;font-weight:700;text-decoration:none;padding:12px 24px;border-radius:999px;font-size:15px;" target="_blank" rel="noopener noreferrer">${escapeHtml(btnMatch[1].trim())}</a></div>`,
        );
        i++;
        continue;
      }
    }

    // Headings
    const hMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (hMatch) {
      const level = hMatch[1].length;
      const styles: Record<number, string> = {
        1: "font-size:22px;line-height:1.3;font-weight:800;color:#111827;margin:0 0 14px 0;",
        2: "font-size:18px;line-height:1.35;font-weight:700;color:#111827;margin:18px 0 10px 0;",
        3: "font-size:16px;line-height:1.4;font-weight:700;color:#1f2937;margin:14px 0 8px 0;",
      };
      blocks.push(`<h${level} style="${styles[level]}">${formatInlineHtml(hMatch[2])}</h${level}>`);
      i++;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i++;
      }
      blocks.push(
        `<blockquote style="border-left:3px solid #F44336;margin:0 0 16px 0;padding:4px 0 4px 14px;color:#4b5563;font-style:italic;">${quoteLines.map(formatInlineHtml).join("<br />")}</blockquote>`,
      );
      continue;
    }

    // Unordered list
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*+]\s+/, ""));
        i++;
      }
      blocks.push(
        `<ul style="margin:0 0 16px 0;padding-left:22px;color:#374151;">${items
          .map((item) => `<li style="margin-bottom:6px;line-height:1.6;">${formatInlineHtml(item)}</li>`)
          .join("")}</ul>`,
      );
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ""));
        i++;
      }
      blocks.push(
        `<ol style="margin:0 0 16px 0;padding-left:22px;color:#374151;">${items
          .map((item) => `<li style="margin-bottom:6px;line-height:1.6;">${formatInlineHtml(item)}</li>`)
          .join("")}</ol>`,
      );
      continue;
    }

    // Paragraph
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !lines[i].trim().startsWith("```") &&
      !lines[i].trim().startsWith(">") &&
      !/^(#{1,3})\s+/.test(lines[i].trim()) &&
      !/^[-*+]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim()) &&
      !/^(-{3,}|\*{3,}|_{3,})$/.test(lines[i].trim()) &&
      !/^\[!button\s+([^\]]+)\]\(([^)\s]+)\)$/i.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }
    blocks.push(
      `<p style="margin:0 0 16px 0;line-height:1.6;color:#374151;font-size:15px;">${paraLines
        .map(formatInlineHtml)
        .join("<br />")}</p>`,
    );
  }

  return blocks.join("\n");
}

/**
 * Converts Markdown into clean, readable plain text for multipart email text fallbacks.
 */
export function renderMarkdownToText(markdown: string): string {
  let text = markdown.replace(/\r\n/g, "\n").trim();
  if (!text) return "";

  text = text.replace(/\[!button\s+([^\]]+)\]\(([^)\s]+)\)/gi, "$1: $2");
  text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, "$1 ($2)");
  text = text.replace(/^#{1,3}\s+/gm, "");
  text = text.replace(/\*\*([^*\n]+)\*\*/g, "$1");
  text = text.replace(/\*([^*\n]+)\*/g, "$1");
  text = text.replace(/`([^`\n]+)`/g, "$1");
  text = text.replace(/^```[^\n]*\n([\s\S]*?)^```/gm, "$1");
  return text.trim();
}
