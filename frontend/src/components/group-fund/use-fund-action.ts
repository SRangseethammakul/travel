"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import type { ActionResult } from "@/lib/api/expense-actions";
import { showFlash } from "@/lib/flash-client";

/** A refusal this young when the component goes away means the re-render removed the dialog that was showing it. */
const RECENT_MS = 3000;
const RESET_MS = 1500;

/**
 * One way for every Group Fund dialog to run an action and report a refusal exactly once.
 * - The dialog is still there after the page re-renders: the message shows inline in it, no toast.
 * - The re-render removed the dialog (the Group Fund was deleted or closed, so its button is gone): the message
 *   would vanish with it, so it is shown as a toast on the same page instead.
 * The Server Action itself leaves no toast, so nothing turns up later on another page.
 */
export function useFundAction() {
  const [error, setErrorState] = useState("");
  const [pending, startTransition] = useTransition();
  const mounted = useRef(true);
  const refused = useRef<{ message: string; at: number } | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      const r = refused.current;
      refused.current = null;
      if (r && Date.now() - r.at < RECENT_MS) showFlash({ message: r.message, tone: "error" });
    };
  }, []);

  /** For messages the form itself raises, and `""` to clear. */
  const setError = useCallback((message: string) => {
    refused.current = null;
    setErrorState(message);
  }, []);

  /** The person closed the dialog after seeing the refusal: it was seen, so no toast may repeat it on the next page. */
  const dismiss = useCallback(() => {
    refused.current = null;
  }, []);

  const run = (action: () => Promise<ActionResult>, onDone?: () => void) =>
    startTransition(async () => {
      setError("");
      const result = await action();
      if (result?.error) {
        const message = `ยังไม่ได้ทำรายการนี้ ${result.error}`;
        if (mounted.current) {
          const mine = { message, at: Date.now() };
          refused.current = mine;
          setErrorState(result.error);
          // The re-render that could remove the dialog happens at once; later navigation is not a removal.
          setTimeout(() => {
            if (refused.current === mine) refused.current = null;
          }, RESET_MS);
        } else {
          showFlash({ message, tone: "error" });
        }
      } else {
        onDone?.();
      }
    });

  return { error, setError, dismiss, pending, run };
}
