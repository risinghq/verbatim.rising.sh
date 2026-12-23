import type { APIHandler } from "filesystem-routing/api";
import { exportAccount } from "../../../server/people/account";
import { signedIn } from "../../../server/people/context";

export const GET: APIHandler = async () => {
  const { db, user } = await signedIn();
  const data = await exportAccount(db, user);
  const day = new Date(data.exportedAt).toISOString().slice(0, 10);
  return Response.json(data, {
    headers: {
      "Content-Disposition": `attachment; filename="verbatim-${day}.json"`,
      "Cache-Control": "no-store",
    },
  });
};
