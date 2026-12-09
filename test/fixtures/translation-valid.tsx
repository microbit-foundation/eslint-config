import type { ReactNode } from "react";

// Wrapped, the text moves with its element.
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
      <span>{children}</span>
    </button>
  );
}
