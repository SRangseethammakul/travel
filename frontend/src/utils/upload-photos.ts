import { prepareImage } from "@/lib/image-resize";
import { MAX_PHOTO_BYTES } from "@/lib/place-photos";

/**
 * Uploads the photos picked on an Add form one by one, after the item is saved:
 * resize in the browser, then `upload` (one Server Action call per file, `null` = done).
 * Never throws: a photo that fails (too big, refused, offline) is counted and the rest go on.
 * `onProgress` gets "2/5" before each file. Returns how many failed.
 */
export async function uploadPickedPhotos(
  files: readonly File[],
  upload: (form: FormData) => Promise<unknown>,
  onProgress?: (label: string) => void,
): Promise<number> {
  let failed = 0;
  for (const [i, picked] of files.entries()) {
    onProgress?.(`${i + 1}/${files.length}`);
    try {
      const file = await prepareImage(picked);
      if (file.size > MAX_PHOTO_BYTES) {
        failed++;
        continue;
      }
      const form = new FormData();
      form.append("file", file, file.name);
      if (await upload(form)) failed++;
    } catch {
      failed++;
    }
  }
  return failed;
}
