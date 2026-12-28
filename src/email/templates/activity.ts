import { escapeHtml } from "../markdown.ts";
import { EMAIL_STRINGS } from "../strings.ts";
import type { ActivityEvent, EmailLocale } from "../types.ts";
import { renderEmailLayout, renderTextLayout } from "./layout.ts";

export interface ActivityTemplateOptions {
  event: ActivityEvent;
  appBaseUrl: string;
  preferencesUrl: string;
  unsubscribeUrl: string;
}

export function renderActivityEmail(
  locale: EmailLocale,
  opts: ActivityTemplateOptions,
): { subject: string; html: string; text: string } {
  const copy = EMAIL_STRINGS[locale];
  const baseUrl = opts.appBaseUrl.replace(/\/$/, "");

  let subject: string;
  let bodyLine: string;
  let ctaLabel: string;
  let ctaUrl: string;

  switch (opts.event.kind) {
    case "song_shared":
      subject = copy.activity.songSharedSubject(opts.event.actorName, opts.event.songTitle);
      bodyLine = copy.activity.songSharedBody(opts.event.actorName, opts.event.songTitle);
      ctaLabel = copy.activity.songSharedCta;
      ctaUrl = `${baseUrl}/songs/${encodeURIComponent(opts.event.songId)}`;
      break;
    case "setlist_shared":
      subject = copy.activity.setlistSharedSubject(
        opts.event.actorName,
        opts.event.setlistTitle,
      );
      bodyLine = copy.activity.setlistSharedBody(
        opts.event.actorName,
        opts.event.setlistTitle,
      );
      ctaLabel = copy.activity.setlistSharedCta;
      ctaUrl = `${baseUrl}/setlists/${encodeURIComponent(opts.event.setlistId)}`;
      break;
    case "band_added":
      subject = copy.activity.bandAddedSubject(opts.event.bandName);
      bodyLine = copy.activity.bandAddedBody(opts.event.bandName, opts.event.actorName);
      ctaLabel = copy.activity.bandAddedCta;
      ctaUrl = `${baseUrl}/bands/${encodeURIComponent(opts.event.bandId)}`;
      break;
  }

  const bodyHtml = `<p style="margin:0 0 12px 0;line-height:1.6;color:#111827;font-size:15px;">${escapeHtml(bodyLine)}</p>`;

  const html = renderEmailLayout({
    locale,
    title: subject,
    bodyHtml,
    ctaLabel,
    ctaUrl,
    footerReason: copy.footer.activityReason,
    preferencesUrl: opts.preferencesUrl,
    unsubscribeUrl: opts.unsubscribeUrl,
  });

  const text = renderTextLayout({
    locale,
    bodyText: bodyLine,
    ctaLabel,
    ctaUrl,
    footerReason: copy.footer.activityReason,
    preferencesUrl: opts.preferencesUrl,
    unsubscribeUrl: opts.unsubscribeUrl,
  });

  return { subject, html, text };
}
