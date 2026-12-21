import { z } from "zod";

export const FEEDBACK_CATEGORIES = ["suggestion", "bug", "feature", "other"] as const;
export type FeedbackCategory = (typeof FEEDBACK_CATEGORIES)[number];

export const FEEDBACK_SOURCES = ["button", "prompt"] as const;

/** Body accepted by POST /api/feedback. Either a rating or a message is required. */
export const FeedbackRequestSchema = z
  .object({
    rating: z.number().int().min(1).max(5).optional(),
    category: z.enum(FEEDBACK_CATEGORIES).default("other"),
    message: z.string().trim().max(2000).default(""),
    source: z.enum(FEEDBACK_SOURCES).default("button"),
    appVersion: z.string().max(32).optional(),
    route: z.string().max(200).optional(),
    locale: z.string().max(10).optional(),
  })
  .refine((f) => f.rating !== undefined || f.message.length > 0, {
    message: "rating or message is required",
  });

export type FeedbackRequest = z.infer<typeof FeedbackRequestSchema>;

export interface Feedback extends FeedbackRequest {
  id?: string;
  userId: string;
  email?: string;
  userAgent?: string;
  created_at: string;
}
