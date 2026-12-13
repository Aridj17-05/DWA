import type { ReactNode } from "react";

type EmptyStateProps = {
  icon: ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
};

/* Nothing to show yet. The texts come from the caller, already translated. */
export function EmptyState({ icon, title, description, actionLabel, onAction }: EmptyStateProps) {
  return (
    <div className="px-6 py-14 text-center">
      <div aria-hidden className="mx-auto grid size-12 place-items-center rounded-full bg-paper text-muted ring-1 ring-line">
        {icon}
      </div>
      <p className="mt-4 font-semibold">{title}</p>
      <p className="mx-auto mt-1 max-w-md text-sm text-muted">{description}</p>
      {actionLabel && onAction && (
        <button type="button" onClick={onAction} className="mt-5 inline-flex h-10 items-center gap-2 rounded-xl bg-green px-4 text-sm font-medium text-white hover:bg-green-700">
          {actionLabel}
        </button>
      )}
    </div>
  );
}
