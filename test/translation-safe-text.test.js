/**
 * (c) 2026, Micro:bit Educational Foundation and contributors
 *
 * SPDX-License-Identifier: MIT
 */
import { RuleTester } from "eslint";
import { describe, it } from "node:test";
import tseslint from "typescript-eslint";
import rule from "../lib/translation-safe-text.js";

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

const ruleTester = new RuleTester({
  languageOptions: {
    parser: tseslint.parser,
    parserOptions: { ecmaFeatures: { jsx: true } },
  },
});

const tsx = (test) => ({
  filename: "component.tsx",
  ...(typeof test === "string" ? { code: test } : test),
});

const rich = `values={{ b: (c) => <b>{c}</b> }}`;

ruleTester.run("translation-safe-text", rule, {
  valid: [
    // A sibling after the text is appended, never inserted before it.
    `const A = ({ r, c }) => <label>{c}{r ? <span>*</span> : null}</label>;`,
    // Wrapped, the text moves with its element.
    `const A = ({ i, c }) => <b>{i ? <i /> : null}<span>{c}</span></b>;`,
    `const A = ({ s }) => <p>{s && <span><FormattedMessage id="n" /></span>}</p>;`,
    // Keyed elements, with and without optional chaining.
    `const A = ({ items }) => <ul>{items.map((i) => <li key={i}>{i}</li>)}</ul>;`,
    `const A = ({ p, o }) => <select>{p && <option>{p}</option>}{o?.map((v) => <option key={v}>{v}</option>)}</select>;`,
    // Elements stay put, including through a local constant.
    `const A = ({ c }) => <li><Icon />{c}</li>;`,
    `const A = () => { const icon = <i />; return <p>{icon} Hello</p>; };`,
    `const A = ({ c }) => <p>{(<Icon />) as any}{c}</p>;`,
    `const A = () => <p><FormattedMessage id="a" /> <FormattedMessage id="b" /></p>;`,
    // Expressions that always render text stay put.
    `const A = ({ i, s }) => <b>{intl.formatMessage({ id: "n" })} ({i + 1}/{s.length})</b>;`,
    // A portal renders into its own container, TypeScript wrapper or not.
    `const A = ({ t, c }) => <div>{t && createPortal(<b />, t)}{c}</div>;`,
    `const A = ({ t, c }) => <div>{t && (createPortal(<b />, t) as any)}{c}</div>;`,
    // Plain text of the same kind in both branches is updated in place.
    `const A = ({ n }) => <h2>{n > 1 ? <FormattedMessage id="m" values={{ n }} /> : <FormattedMessage id="o" />}</h2>;`,
    // A function declaration's parameter isn't the function.
    `function A({ n }) { return <h2>{n > 1 ? <FormattedMessage id="m" values={{ n }} /> : <FormattedMessage id="o" />}</h2>; }`,
    `const A = ({ on }) => <p>{on ? "a" : "b"} items</p>;`,
    `const A = ({ on, c }) => <p>{on ? <b>On</b> : <b>Off</b>}{c}</p>;`,
    // Distinct keys make React replace the branch rather than patch it.
    `const A = ({ l }) => <p>{l ? <span key="l"><FormattedMessage id="h" ${rich} /></span> : <span key="p"><FormattedMessage id="h" /></span>}</p>;`,
    // Translators leave translate="no" content alone.
    `const A = ({ ls }) => <div translate="no">{ls.map((l) => <div key={l}>{l.length > 0 ? l : <br />}</div>)}</div>;`,
    `const A = ({ s, c }) => <p translate={"no"}>{s && "x"}{c}</p>;`,
    // The same constant used twice isn't a cycle.
    `const A = ({ open }) => { const sep = <hr />; return <p>{open && <>{sep}<b />{sep}</>}</p>; };`,
    // A capitalised helper with two parameters isn't a component.
    "const M = (x, y) => `M ${x} ${y}`;",
    // A component that returns nothing.
    `function A({ s }) { if (!s) return; return <b />; }`,
    // Only the configured components count as text.
    {
      code: `const A = ({ s }) => <p>{s && <FormattedMessage id="n" />}</p>;`,
      options: [{ textComponents: ["T"] }],
    },
  ].map(tsx),
  invalid: [
    // An optional element is inserted before the text.
    {
      code: `const A = ({ i, c }) => <b>{i ? <i /> : null}{c}</b>;`,
      errors: [{ messageId: "sibling", line: 1, column: 46 }],
    },
    // The text itself is inserted and removed.
    {
      code: `const A = ({ s }) => <p>{s && <FormattedMessage id="n" />}</p>;`,
      errors: [{ messageId: "conditional", line: 1, column: 25 }],
    },
    {
      code: `const A = ({ l }) => <p>{l || <FormattedMessage id="d" />}</p>;`,
      errors: [{ messageId: "conditional", line: 1, column: 25 }],
    },
    {
      code: `const A = ({ l }) => <p>{l ?? <FormattedMessage id="d" />}</p>;`,
      errors: [{ messageId: "conditional", line: 1, column: 25 }],
    },
    // An empty list renders "0".
    {
      code: `const A = ({ items }) => <div>{items.length && <ul />}</div>;`,
      errors: [{ messageId: "conditional", line: 1, column: 31 }],
    },
    // A rich message renders elements, a plain one a string.
    {
      code: `const A = ({ l }) => <p>{l ? <FormattedMessage id="b" ${rich} /> : <FormattedMessage id="b" />}</p>;`,
      errors: [{ messageId: "conditional", line: 1, column: 25 }],
    },
    // A message swapped for a string.
    {
      code: `const A = ({ id }) => <p>{id ? <FormattedMessage id={id} /> : " "}</p>;`,
      errors: [{ messageId: "conditional", line: 1, column: 26 }],
    },
    // Whitespace still renders a text node, inserted before the text.
    {
      code: `const A = ({ a, c }) => <p>{a && " "}{c}</p>;`,
      errors: [{ messageId: "sibling", line: 1, column: 38 }],
    },
    // Fragments place their children in the parent.
    {
      code: `const A = ({ c, l }) => <p>{c && <b />}<>{l}</></p>;`,
      errors: [{ messageId: "sibling", line: 1, column: 42 }],
    },
    {
      code: `const A = ({ c, l }) => <p>{c && <b />}<Fragment>{l}</Fragment></p>;`,
      errors: [{ messageId: "sibling", line: 1, column: 50 }],
    },
    {
      code: `const A = ({ c, l }) => <p>{c && <><>{l}</></>}</p>;`,
      errors: [{ messageId: "conditional", line: 1, column: 28 }],
    },
    // Callers can't see that these render bare text.
    {
      code: `function L({ l }) { return l; }`,
      errors: [{ messageId: "returned", line: 1, column: 28 }],
    },
    {
      code: `function H() { return <>Hello</>; }`,
      errors: [{ messageId: "returned", line: 1, column: 23 }],
    },
    {
      code: `const H = ({ l }) => <>{l}<b /></>;`,
      errors: [{ messageId: "returned", line: 1, column: 22 }],
    },
    // React patches the shared <span>, so the text inside it is removed.
    {
      code: `const A = ({ l }) => <p>{l ? <span><FormattedMessage id="h" ${rich} /></span> : <span><FormattedMessage id="h" /></span>}</p>;`,
      errors: [{ messageId: "keys", line: 1, column: 26 }],
    },
    {
      code: `const A = ({ l }) => { const b = (c) => <b>{c}</b>; return <p>{l ? <span><FormattedMessage id="h" values={{ b }} /></span> : <span><FormattedMessage id="h" /></span>}</p>; };`,
      errors: [{ messageId: "keys", line: 1, column: 64 }],
    },
    // The configured components count as text.
    {
      code: `const A = ({ s }) => <p>{s && <T />}</p>;`,
      options: [{ textComponents: ["T"] }],
      errors: [{ messageId: "conditional", line: 1, column: 25 }],
    },
  ].map(tsx),
});
