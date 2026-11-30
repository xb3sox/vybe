import { describe, expect, it, vi } from "vitest";

import { toast } from "@workspace/ui-web/toast-manager";

/* The lazy `<Toaster>` relies on these: toasts raised before it mounts must not be lost. */
describe("light toast manager", () => {
  it("keeps toasts raised before a viewport listens and replays them in order", () => {
    const first = toast.add({ title: "one" });
    toast.close(first);

    const events: { action: string; options: { id?: string } }[] = [];
    const unsubscribe = toast[" subscribe"]((event) => events.push(event));

    expect(events.map((event) => event.action)).toEqual(["add", "close"]);
    expect(events[0]?.options.id).toBe(first);
    expect(events[1]?.options.id).toBe(first);

    /* Live once someone listens: no second replay. */
    toast.add({ title: "two" });
    expect(events).toHaveLength(3);
    unsubscribe();
  });

  it("asks for the viewport on the first toast nobody can show yet", () => {
    const onDemand = vi.fn<() => void>();
    const stop = toast.onDemand(onDemand);
    expect(onDemand).not.toHaveBeenCalled();

    toast.add({ title: "three", id: "fixed-id", type: "success" });
    expect(onDemand).toHaveBeenCalledTimes(1);

    const events: { options: { id?: string; type?: string } }[] = [];
    const unsubscribe = toast[" subscribe"]((event) => events.push(event));
    expect(events[0]?.options).toMatchObject({
      id: "fixed-id",
      type: "success",
    });

    unsubscribe();
    stop();
  });

  it("hands back the promise it was given and passes it to the viewport", async () => {
    const seen: unknown[] = [];
    const unsubscribe = toast[" subscribe"]((event) =>
      seen.push(event.options.promise),
    );
    const work = Promise.resolve(42);

    const result = toast.promise(work, {
      loading: "…",
      success: "done",
      error: "failed",
    });

    expect(seen[0]).toBe(work);
    await expect(result).resolves.toBe(42);
    unsubscribe();
  });
});
