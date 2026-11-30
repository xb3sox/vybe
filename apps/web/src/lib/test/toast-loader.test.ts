import { describe, expect, it, vi } from "vitest";

import { toast } from "@workspace/ui-web/toast-manager";

import {
  createRetryingLoader,
  onViewportFailure,
  reportViewportFailure,
  toastTexts,
} from "../../modules/common/toast-loader";

import type { ComponentType } from "react";

const Viewport: ComponentType = () => null;

/* What `<Toaster>` relies on when the toast viewport chunk fails to load. */
describe("lazy toast viewport", () => {
  it("forgets a failed chunk load so the next attempt fetches again, and shares a running one", async () => {
    const importer = vi
      .fn<() => Promise<ComponentType>>()
      .mockRejectedValueOnce(new Error("ChunkLoadError"))
      .mockResolvedValue(Viewport);
    const load = createRetryingLoader(importer);

    await expect(load()).rejects.toThrow("ChunkLoadError");

    const [first, second] = [load(), load()];
    expect(first).toBe(second);
    await expect(first).resolves.toEqual({ default: Viewport });
    expect(importer).toHaveBeenCalledTimes(2);
  });

  it("hands the queued toasts to the fallback as text, and they are not replayed later", () => {
    toast.add({ title: "Report sent", description: "Thank you." });
    toast.add({ title: "Second" });
    toast.close("some-id");

    expect(toastTexts(toast.takePending())).toEqual([
      "Report sent Thank you.",
      "Second",
    ]);

    const replayed: string[] = [];
    const unsubscribe = toast[" subscribe"]((event) =>
      replayed.push(event.action),
    );
    expect(replayed).toEqual([]);
    unsubscribe();
  });

  it("tells the toaster when the chunk failed, until it stops listening", () => {
    const listener = vi.fn<() => void>();
    const stop = onViewportFailure(listener);

    reportViewportFailure();
    stop();
    reportViewportFailure();

    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("keeps only readable text", () => {
    expect(
      toastTexts([
        { action: "add", options: { title: "Saved" } },
        { action: "add", options: { title: 42 } },
      ]),
    ).toEqual(["Saved"]);
  });
});
