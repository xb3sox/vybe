import { describe, expect, it, vi } from "vitest";

import { toast } from "@workspace/ui-web/toast-manager";

import {
  createViewportLoader,
  toastTexts,
} from "../../modules/common/toast-loader";

/* What `<Toaster>` does when the toast viewport chunk fails to load. */
describe("lazy toast viewport loader", () => {
  it("shows queued toasts as text when the viewport fails to load, then retries on the next toast", async () => {
    const load = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error("ChunkLoadError"))
      .mockResolvedValueOnce("viewport");
    const onLoaded = vi.fn<(viewport: string) => void>();
    const onFailed = vi.fn<(texts: string[]) => void>();
    const stop = toast.onDemand(
      createViewportLoader({ load, onLoaded, onFailed }),
    );

    toast.add({ title: "Report sent", description: "Thank you." });
    toast.add({ title: "Second" });
    await vi.waitFor(() => expect(onFailed).toHaveBeenCalledTimes(1));

    expect(onFailed).toHaveBeenCalledWith(["Report sent Thank you.", "Second"]);
    expect(load).toHaveBeenCalledTimes(1);
    expect(onLoaded).not.toHaveBeenCalled();

    /* Handed to the fallback, so they are not shown twice once a viewport exists. */
    const replayed: string[] = [];
    const unsubscribe = toast[" subscribe"]((event) =>
      replayed.push(event.action),
    );
    expect(replayed).toEqual([]);
    unsubscribe();

    toast.add({ title: "Third" });
    await vi.waitFor(() => expect(onLoaded).toHaveBeenCalledWith("viewport"));
    expect(load).toHaveBeenCalledTimes(2);

    /* The toast that triggered the retry waits for the viewport. */
    const later: string[] = [];
    const unsubscribeLater = toast[" subscribe"]((event) =>
      later.push(event.action),
    );
    expect(later).toEqual(["add"]);
    unsubscribeLater();
    stop();
  });

  it("keeps only readable text for the fallback", () => {
    expect(
      toastTexts([
        { action: "add", options: { title: "Saved" } },
        { action: "close", options: { id: "x" } },
        { action: "add", options: { title: 42 } },
      ]),
    ).toEqual(["Saved"]);
  });
});
