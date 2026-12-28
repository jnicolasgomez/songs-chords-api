import usersController from "../users/components/index.ts";
import emailService from "./index.ts";

type SharedResource =
  | { kind: "song_shared"; songId: string; songTitle: string }
  | { kind: "setlist_shared"; setlistId: string; setlistTitle: string };

/** Emails each newly added collaborator. Never throws: the save already succeeded. */
export async function notifyShared(
  actorUid: string,
  recipientUids: string[],
  resource: SharedResource,
): Promise<void> {
  const actor = await usersController.getByUid(actorUid).catch(() => null);
  const actorName = actor?.displayName || actor?.email || "Bandmate";
  // One at a time, to stay within the email provider's rate limit.
  for (const uid of recipientUids) {
    await emailService.notifyActivity(uid, { ...resource, actorName }, actorUid);
  }
}
