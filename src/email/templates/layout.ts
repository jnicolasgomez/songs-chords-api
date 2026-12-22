import { escapeHtml } from "../markdown.ts";
import { EMAIL_STRINGS } from "../strings.ts";
import type { EmailLocale } from "../types.ts";

export interface LayoutOptions {
  locale: EmailLocale;
  title: string;
  preheader?: string;
  bodyHtml: string;
  ctaLabel?: string;
  ctaUrl?: string;
  footerReason: string;
  preferencesUrl?: string;
  unsubscribeUrl?: string;
}

export function renderEmailLayout(opts: LayoutOptions): string {
  const copy = EMAIL_STRINGS[opts.locale];
  const preheaderHtml = opts.preheader
    ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(opts.preheader)}</div>`
    : "";

  const ctaHtml =
    opts.ctaLabel && opts.ctaUrl
      ? `<div style="margin:24px 0 8px 0;">
          <a href="${escapeHtml(opts.ctaUrl)}" style="display:inline-block;background-color:#F44336;color:#ffffff;font-weight:700;text-decoration:none;padding:12px 26px;border-radius:999px;font-size:15px;" target="_blank" rel="noopener noreferrer">${escapeHtml(opts.ctaLabel)}</a>
        </div>`
      : "";

  const footerLinks: string[] = [];
  if (opts.preferencesUrl) {
    footerLinks.push(
      `<a href="${escapeHtml(opts.preferencesUrl)}" style="color:#6b7280;text-decoration:underline;">${escapeHtml(copy.footer.managePreferences)}</a>`,
    );
  }
  if (opts.unsubscribeUrl) {
    footerLinks.push(
      `<a href="${escapeHtml(opts.unsubscribeUrl)}" style="color:#6b7280;text-decoration:underline;">${escapeHtml(copy.footer.unsubscribe)}</a>`,
    );
  }
  const footerLinksHtml =
    footerLinks.length > 0
      ? `<p style="margin:8px 0 0 0;font-size:12px;color:#6b7280;">${footerLinks.join(" &middot; ")}</p>`
      : "";

  return `<!DOCTYPE html>
<html lang="${opts.locale}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(opts.title)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f5f6f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111827;">
  ${preheaderHtml}
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f5f6f8;padding:28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:580px;background-color:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 2px 8px rgba(17,24,39,0.06);">
          <tr>
            <td style="background-color:#F44336;padding:18px 28px;">
              <span style="font-size:20px;font-weight:800;color:#ffffff;letter-spacing:0.3px;">Bandmate</span>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 28px 24px 28px;">
              ${opts.bodyHtml}
              ${ctaHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:18px 28px 24px 28px;border-top:1px solid #f1f3f5;background-color:#fafafa;">
              <p style="margin:0;font-size:12px;line-height:1.5;color:#6b7280;">${escapeHtml(opts.footerReason)}</p>
              ${footerLinksHtml}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function renderTextLayout(opts: {
  locale: EmailLocale;
  bodyText: string;
  ctaLabel?: string;
  ctaUrl?: string;
  footerReason: string;
  preferencesUrl?: string;
  unsubscribeUrl?: string;
}): string {
  const copy = EMAIL_STRINGS[opts.locale];
  const sections: string[] = [opts.bodyText.trim()];
  if (opts.ctaLabel && opts.ctaUrl) {
    sections.push(`${opts.ctaLabel}: ${opts.ctaUrl}`);
  }
  const footerLines = ["---", opts.footerReason];
  if (opts.preferencesUrl) {
    footerLines.push(`${copy.footer.managePreferences}: ${opts.preferencesUrl}`);
  }
  if (opts.unsubscribeUrl) {
    footerLines.push(`${copy.footer.unsubscribe}: ${opts.unsubscribeUrl}`);
  }
  sections.push(footerLines.join("\n"));
  return sections.join("\n\n");
}
