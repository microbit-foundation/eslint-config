import type { ReactNode } from "react";

// An optional icon is inserted before the text.
export function Button({
  icon,
  children,
}: {
  icon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <button>
      {icon ? <span>{icon}</span> : null}
      {children}
    </button>
  );
}
