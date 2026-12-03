import { describe, expect, it, vi } from "vitest";
import { uploadPickedPhotos } from "./upload-photos";

const pic = (name: string) => new File([new Uint8Array(10)], name, { type: "image/png" });

describe("uploadPickedPhotos", () => {
  it("uploads each file in order, reports n/m progress and counts failures", async () => {
    const seen: string[] = [];
    const upload = vi.fn(async (form: FormData) => {
      const name = (form.get("file") as File).name;
      seen.push(name);
      return name === "b.png" ? { error: "x", code: "photo_limit" } : null;
    });
    const progress: string[] = [];
    const failed = await uploadPickedPhotos([pic("a.png"), pic("b.png"), pic("c.png")], upload, (l) => progress.push(l));
    expect(seen).toEqual(["a.png", "b.png", "c.png"]);
    expect(progress).toEqual(["1/3", "2/3", "3/3"]);
    expect(failed).toBe(1);
  });

  it("counts a thrown upload as failed and keeps going", async () => {
    const upload = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(null);
    expect(await uploadPickedPhotos([pic("a.png"), pic("b.png")], upload)).toBe(1);
    expect(upload).toHaveBeenCalledTimes(2);
  });
});
