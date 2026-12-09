import type { ReactNode } from "react";

declare function FormattedMessage(props: {
  id: string;
  values?: Record<string, unknown>;
}): ReactNode;
declare function createPortal(children: ReactNode, target: Element): ReactNode;
declare function Icon(): ReactNode;
declare const intl: { formatMessage(descriptor: { id: string }): string };

interface FieldLabelProps {
  isRequired?: boolean;
  children: ReactNode;
}

// A sibling after the text is appended, never inserted before it.
export function FieldLabel({ isRequired, children }: FieldLabelProps) {
  return (
    <label>
      {children}
      {isRequired ? <span>*</span> : null}
    </label>
  );
}

interface ButtonProps {
  icon?: ReactNode;
  children: ReactNode;
}

// Wrapped, the text moves with its element.
export function Button({ icon, children }: ButtonProps) {
  return (
    <button>
      {icon ? <span>{icon}</span> : null}
      <span>{children}</span>
    </button>
  );
}

// Wrapped inside the condition, the element is removed as a whole.
export function Notice({ show }: { show: boolean }) {
  return (
    <p>
      {show && (
        <span>
          <FormattedMessage id="notice" />
        </span>
      )}
    </p>
  );
}

// Keyed elements, and a local constant holding JSX.
export function List({ items }: { items: string[] }) {
  const heading = <h2>Items</h2>;
  return (
    <div>
      {heading}
      <ul>
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  );
}

// A portal renders into its own container, not among the siblings.
export function Card({
  target,
  children,
}: {
  target: Element | null;
  children: ReactNode;
}) {
  return (
    <div>
      {target && createPortal(<button />, target)}
      {children}
    </div>
  );
}

// Elements and expressions that always render text stay put.
export function Counter({ index, steps }: { index: number; steps: string[] }) {
  return (
    <button>
      {intl.formatMessage({ id: "next" })} ({index + 1}/{steps.length})
    </button>
  );
}

export function Intro() {
  return (
    <p>
      <FormattedMessage id="first" /> <FormattedMessage id="second" />
    </p>
  );
}

export function NavItem({ children }: { children: ReactNode }) {
  return (
    <li>
      <Icon />
      {children}
    </li>
  );
}

// Plain messages in both branches: React updates the text in place.
export function Heading({ count }: { count: number }) {
  return (
    <h2>
      {count > 1 ? (
        <FormattedMessage id="many" values={{ count }} />
      ) : (
        <FormattedMessage id="one" />
      )}
    </h2>
  );
}

// Distinct keys make React replace the branch rather than patch it.
export function Hint({ link }: { link: boolean }) {
  return (
    <p>
      {link ? (
        <span key="link">
          <FormattedMessage
            id="hint"
            values={{ b: (chunks: ReactNode) => <b>{chunks}</b> }}
          />
        </span>
      ) : (
        <span key="plain">
          <FormattedMessage id="hint" />
        </span>
      )}
    </p>
  );
}

// Text of the same structure in both branches is updated in place.
export function Status({ on }: { on: boolean }) {
  return <p>{on ? <b>On</b> : <b>Off</b>}</p>;
}

// Optional chaining still renders keyed elements.
export function Choice({
  placeholder,
  options,
}: {
  placeholder?: string;
  options?: string[];
}) {
  return (
    <select>
      {placeholder && <option value="">{placeholder}</option>}
      {options?.map((option) => (
        <option key={option} value={option}>
          {option}
        </option>
      ))}
    </select>
  );
}

// Translators leave translate="no" content alone.
export function Code({ lines }: { lines: string[] }) {
  return (
    <div translate="no">
      {lines.map((line) => (
        <div key={line}>{line.length > 0 ? line : <br />}</div>
      ))}
    </div>
  );
}

// A capitalised helper with two parameters isn't a component.
export const M = (x: number, y: number) => `M ${x} ${y}`;
