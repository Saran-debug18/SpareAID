import Link from "next/link";
import { btn } from "@/components/app/button-styles";
import { EmptyState } from "@/components/app/empty-state";

/** Shown when a signed-in account opens a screen that its role cannot use. */
export function AccessDenied({
  title = "Not authorized for this screen",
  copy,
}: {
  title?: string;
  copy: string;
}) {
  return (
    <EmptyState
      title={title}
      copy={copy}
      action={
        <Link href="/dashboard" className={`${btn.dark} px-3 py-1.5`}>
          Back to overview
        </Link>
      }
    />
  );
}
