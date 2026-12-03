import { Icon } from "@/components/ui/Icon";

/** Camera icon and the number of Expense Photos, for list rows. Nothing when there are none. */
export function PhotoCount({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span className="ml-1.5 inline-flex items-center gap-0.5 align-middle text-xs text-ink-muted">
      <Icon name="camera" size={14} />
      <span aria-hidden="true">{count}</span>
      <span className="sr-only">มีรูป {count} รูป</span>
    </span>
  );
}
