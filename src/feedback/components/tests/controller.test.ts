import controllerFactory from "../controller.ts";
import { FeedbackRequestSchema } from "../../types/types.ts";
import type { Feedback } from "../../types/types.ts";
import type { Store } from "../../../songs/types/types.ts";

jest.mock("../../../store/firestore.ts", () => ({}));

function makeMockStore() {
  const saved: { table: string; data: Feedback }[] = [];
  const store = {
    upsert: jest.fn(async (table: string, data: Feedback) => {
      saved.push({ table, data });
      return { id: "fb-1" };
    }),
  } as unknown as Store<Feedback>;
  return { store, saved };
}

describe("feedback controller", () => {
  it("stores feedback with user context and timestamp", async () => {
    const { store, saved } = makeMockStore();
    const controller = controllerFactory(store);

    const body = FeedbackRequestSchema.parse({ rating: 4, category: "bug", message: "Crash" });
    const res = await controller.submit(body, { userId: "u1", email: "u1@example.com" });

    expect(res).toEqual({ id: "fb-1" });
    expect(saved[0].table).toBe("feedback");
    expect(saved[0].data).toMatchObject({
      rating: 4,
      category: "bug",
      message: "Crash",
      source: "button",
      userId: "u1",
      email: "u1@example.com",
    });
    expect(typeof saved[0].data.created_at).toBe("string");
  });

  it("drops undefined fields before writing", async () => {
    const { store, saved } = makeMockStore();
    const controller = controllerFactory(store);

    const body = FeedbackRequestSchema.parse({ rating: 5 });
    await controller.submit(body, { userId: "u1" });

    expect(Object.values(saved[0].data)).not.toContain(undefined);
    expect(saved[0].data).not.toHaveProperty("email");
  });
});

describe("FeedbackRequestSchema", () => {
  it("requires a rating or a message", () => {
    expect(FeedbackRequestSchema.safeParse({}).success).toBe(false);
    expect(FeedbackRequestSchema.safeParse({ message: "   " }).success).toBe(false);
    expect(FeedbackRequestSchema.safeParse({ message: "Nice" }).success).toBe(true);
    expect(FeedbackRequestSchema.safeParse({ rating: 3 }).success).toBe(true);
  });

  it("rejects out-of-range ratings and unknown categories", () => {
    expect(FeedbackRequestSchema.safeParse({ rating: 6 }).success).toBe(false);
    expect(FeedbackRequestSchema.safeParse({ rating: 3, category: "spam" }).success).toBe(false);
  });
});
