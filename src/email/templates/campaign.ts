import {
  interpolateVariables,
  renderMarkdownToHtml,
  renderMarkdownToText,
} from "../markdown.ts";
import { EMAIL_STRINGS } from "../strings.ts";
import type { CampaignCategory, EmailLocale } from "../types.ts";
import { renderEmailLayout, renderTextLayout } from "./layout.ts";

export interface CampaignTemplateData {
  subject: string;
  bodyMarkdown: string;
  displayName?: string;
  category: CampaignCategory;
  preferencesUrl: string;
  unsubscribeUrl?: string;
}

export function renderCampaignEmail(
  locale: EmailLocale,
  data: CampaignTemplateData,
): { subject: string; html: string; text: string } {
  const copy = EMAIL_STRINGS[locale];
  const fallbackName = locale === "en" ? "there" : "";
  const vars = {
    name: data.displayName?.trim() || fallbackName,
  };

  const resolvedSubject = interpolateVariables(data.subject, vars).trim();
  const resolvedMarkdown = interpolateVariables(data.bodyMarkdown, vars);
  const bodyHtml = renderMarkdownToHtml(resolvedMarkdown);
  const bodyText = renderMarkdownToText(resolvedMarkdown);

  const footerReason =
    data.category === "product_updates"
      ? copy.footer.productUpdatesReason
      : copy.footer.transactionalReason;

  const html = renderEmailLayout({
    locale,
    title: resolvedSubject,
    bodyHtml,
    footerReason,
    preferencesUrl: data.preferencesUrl,
    unsubscribeUrl: data.unsubscribeUrl,
  });

  const text = renderTextLayout({
    locale,
    bodyText,
    footerReason,
    preferencesUrl: data.preferencesUrl,
    unsubscribeUrl: data.unsubscribeUrl,
  });

  return {
    subject: resolvedSubject,
    html,
    text,
  };
}
