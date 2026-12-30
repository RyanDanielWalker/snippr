"use client";

import { formatCreated } from "@/lib/snippet-date";
import { useTimeZone } from "@/components/useTimeZone";

/**
 * A day in the reader's time zone: when a snippet or an access token was
 * made, or when a token was last used or stops. `<time>` keeps the exact
 * moment in the markup.
 */
export default function CreatedDate({
  iso,
  className = "",
}: {
  iso: string;
  className?: string;
}) {
  const timeZone = useTimeZone();
  return (
    <time dateTime={iso} className={className}>
      {formatCreated(iso, timeZone)}
    </time>
  );
}
