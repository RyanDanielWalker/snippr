import type { ReactNode } from "react";
import type { ScreenNeed } from "@/lib/empty-state";

// `drag` also needs the sidebar: with the folders behind a button, a mouse in
// a narrow window has nowhere to drop a card.
const CLASSES: Record<ScreenNeed, { met: string; unmet: string }> = {
  sidebar: { met: "max-md:hidden", unmet: "md:hidden" },
  drag: {
    met: "max-md:hidden pointer-coarse:hidden",
    unmet: "hidden max-md:inline pointer-coarse:inline",
  },
};

/**
 * Words that are only true on some screens, and what to say on the others:
 *
 *     <ScreenWords needs="sidebar" otherwise="Open Folders.">
 *       Look in the sidebar.
 *     </ScreenWords>
 *
 * Both are in the HTML and CSS shows one, because the server doesn't know
 * the screen and the first frame has to be right. The hidden one is
 * `display: none`, so a screen reader doesn't read it either.
 */
export default function ScreenWords({
  needs,
  otherwise,
  children,
}: {
  needs: ScreenNeed;
  otherwise: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      <span className={CLASSES[needs].met}>{children}</span>
      <span className={CLASSES[needs].unmet}>{otherwise}</span>
    </>
  );
}
