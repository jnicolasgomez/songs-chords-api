import { getAuth } from "firebase-admin/auth";
import bandsController from "../bands/components/index.ts";
import * as firestore from "../store/firestore.ts";
import type { Store } from "../songs/types/types.ts";
import { createDefaultProvider } from "./provider.ts";
import { createEmailService } from "./service.ts";

const emailService = createEmailService({
  provider: createDefaultProvider(),
  store: firestore as unknown as Store<any>,
  auth: {
    getUser: (uid: string) => getAuth().getUser(uid),
    getUserByEmail: (email: string) => getAuth().getUserByEmail(email),
    listUsers: (maxResults?: number, pageToken?: string) =>
      getAuth().listUsers(maxResults, pageToken),
  },
  getBandById: (bandId: string) => bandsController.getBandById(bandId),
  claimFieldIfUnset: firestore.claimFieldIfUnset,
});

export default emailService;
