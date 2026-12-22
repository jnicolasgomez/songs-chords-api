import { escapeHtml } from "../markdown.ts";
import { EMAIL_STRINGS } from "../strings.ts";
import type { EmailLocale } from "../types.ts";
import { renderEmailLayout, renderTextLayout } from "./layout.ts";

export interface WelcomeTemplateData {
  displayName?: string;
  appUrl: string;
  preferencesUrl: string;
  unsubscribeUrl?: string;
}

export function renderWelcomeEmail(
  locale: EmailLocale,
  data: WelcomeTemplateData,
): { subject: string; html: string; text: string } {
  const copy = EMAIL_STRINGS[locale];
  const trimmedName = data.displayName?.trim();
  const heading = trimmedName
    ? copy.welcome.greetingNamed(trimmedName)
    : copy.welcome.greetingGeneric;

  const bulletsHtml = copy.welcome.bullets
    .map(
      (item) =>
        `<li style="margin-bottom:8px;line-height:1.6;color:#374151;">${escapeHtml(item)}</li>`,
    )
    .join("");

  const bodyHtml = [
    `<h1 style="font-size:22px;line-height:1.3;font-weight:800;color:#111827;margin:0 0 14px 0;">${escapeHtml(heading)}</h1>`,
    `<p style="margin:0 0 16px 0;line-height:1.6;color:#374151;font-size:15px;">${escapeHtml(copy.welcome.intro)}</p>`,
    `<ul style="margin:0 0 8px 0;padding-left:20px;">${bulletsHtml}</ul>`,
  ].join("\n");

  const html = renderEmailLayout({
    locale,
    title: copy.welcome.subject,
    preheader: copy.welcome.preheader,
    bodyHtml,
    ctaLabel: copy.welcome.cta,
    ctaUrl: data.appUrl,
    footerReason: copy.footer.transactionalReason,
    preferencesUrl: data.preferencesUrl,
    unsubscribeUrl: data.unsubscribeUrl,
  });

  const bodyText = [
    heading,
    "",
    copy.welcome.intro,
    "",
    ...copy.welcome.bullets.map((b) => `- ${b}`),
  ].join("\n");

  const text = renderTextLayout({
    locale,
    bodyText,
    ctaLabel: copy.welcome.cta,
    ctaUrl: data.appUrl,
    footerReason: copy.footer.transactionalReason,
    preferencesUrl: data.preferencesUrl,
    unsubscribeUrl: data.unsubscribeUrl,
  });

  return {
    subject: copy.welcome.subject,
    html,
    text,
  };
}
