import * as firestore from "../../store/firestore.ts";
import type { Store } from "../../songs/types/types.ts";
import type { Feedback, FeedbackRequest } from "../types/types.ts";

const FEEDBACK_TABLE = process.env.FEEDBACK_TABLE_NAME || "feedback";

interface SubmitContext {
  userId: string;
  email?: string;
  userAgent?: string;
}

export default function (selectedStore?: Store<Feedback>) {
  const store: Store<Feedback> = selectedStore ?? (firestore as unknown as Store<Feedback>);

  async function submit(body: FeedbackRequest, ctx: SubmitContext): Promise<{ id: string }> {
    const doc: Feedback = {
      ...body,
      userId: ctx.userId,
      created_at: new Date().toISOString(),
      ...(ctx.email ? { email: ctx.email } : {}),
      ...(ctx.userAgent ? { userAgent: ctx.userAgent.slice(0, 300) } : {}),
    };
    // Firestore rejects `undefined` field values.
    const clean = Object.fromEntries(
      Object.entries(doc).filter(([, v]) => v !== undefined),
    ) as Feedback;
    return store.upsert(FEEDBACK_TABLE, clean);
  }

  return { submit };
}
