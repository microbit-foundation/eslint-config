import type { ReactNode } from "react";

declare function FormattedMessage(props: {
  id: string;
  values?: Record<string, unknown>;
}): ReactNode;

interface ButtonProps {
  icon?: ReactNode;
  children: ReactNode;
}

// sibling: an optional icon is inserted before the text.
export function Button({ icon, children }: ButtonProps) {
  return (
    <button>
      {icon ? <span>{icon}</span> : null}
      {children}
    </button>
  );
}

// conditional: the text itself is removed.
export function Notice({ show }: { show: boolean }) {
  return <p>{show && <FormattedMessage id="notice" />}</p>;
}

// conditional: a rich message renders elements, a plain one a string.
export function Body({ link }: { link: boolean }) {
  return (
    <p>
      {link ? (
        <FormattedMessage
          id="body"
          values={{ b: (chunks: ReactNode) => <b>{chunks}</b> }}
        />
      ) : (
        <FormattedMessage id="body" />
      )}
    </p>
  );
}

// conditional: a message swapped for a string.
export function Subtitle({ id }: { id?: string }) {
  return <p>{id ? <FormattedMessage id={id} /> : " "}</p>;
}

// keys: both branches render <span>, so React patches the text inside it.
export function Hint({ link }: { link: boolean }) {
  return (
    <p>
      {link ? (
        <span>
          <FormattedMessage
            id="hint"
            values={{ b: (chunks: ReactNode) => <b>{chunks}</b> }}
          />
        </span>
      ) : (
        <span>
          <FormattedMessage id="hint" />
        </span>
      )}
    </p>
  );
}

// returned: callers can't see that this renders bare text.
export function Label({ label }: { label: string }) {
  return label;
}
