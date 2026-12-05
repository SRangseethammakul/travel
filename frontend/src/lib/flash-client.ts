import { FLASH_COOKIE, FLASH_EVENT, FLASH_MAX_AGE, serializeFlash, type Flash } from "./flash";

/**
 * Shows a toast right now from the browser: leaves the same `flash` cookie a Server Action would,
 * then tells the toast to look for it. For a message the UI itself must keep when its dialog is gone.
 */
export function showFlash(flash: Flash): void {
  document.cookie = `${FLASH_COOKIE}=${encodeURIComponent(serializeFlash(flash))}; Max-Age=${FLASH_MAX_AGE}; path=/; SameSite=Lax`;
  window.dispatchEvent(new Event(FLASH_EVENT));
}
