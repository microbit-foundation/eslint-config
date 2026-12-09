/**
 * (c) 2026, Micro:bit Educational Foundation and contributors
 *
 * SPDX-License-Identifier: MIT
 */

/**
 * Page translators such as Google Translate replace text nodes with their
 * own elements. React still holds the originals, so when it later removes
 * one, or inserts a sibling before one, the browser throws `NotFoundError`
 * and the app crashes. React updating a text node in place is fine. The fix
 * is to render such text inside an element (`TextWrap` from `@microbit/ui`),
 * which React removes and inserts against as a whole.
 *
 * The rule can't see types, so a child expression is assumed to be text
 * (`children`, a ReactNode prop, `formatMessage()`) unless it is JSX, or a
 * local constant or function that evaluates to JSX. Elements of the
 * components named in `textComponents` (default `FormattedMessage`) are text
 * too. Fragments are transparent: their children are checked as children of
 * the enclosing element. It reports:
 *
 * - text after a sibling that can be inserted or removed. A later sibling is
 *   harmless, as React appends it or inserts it before something else;
 * - text rendered conditionally (`?:`, `&&`, `||`, `??`), even as the only
 *   child, unless both branches are plain text of the same kind, which React
 *   updates in place. `items.length && …` counts, as it renders "0";
 * - a component that returns text as its whole output, or a fragment with
 *   text in it, which moves the problem to every caller;
 * - a ternary between two elements of the same type whose text differs in
 *   structure, without distinct keys: React patches the shared element, so
 *   wrapping each branch alone doesn't help.
 *
 * Elements stay put, and each component is responsible for its own output,
 * so a component that sometimes renders nothing isn't caught before text.
 * Expressions that always render text (a literal, template literal,
 * arithmetic, `.length` or `formatMessage()`) stay put too, as does a
 * ternary React patches in place, and a portal places nothing among its
 * siblings. Rich-text `values` count as rich when they are functions or
 * JSX, inline or as local definitions. Anything inside an element marked
 * `translate="no"` is skipped, as translators leave it alone.
 */

const wrapperTypes = new Set([
  "ChainExpression",
  "TSAsExpression",
  "TSNonNullExpression",
  "TSSatisfiesExpression",
  "TSTypeAssertion",
]);

/**
 * The expression without TypeScript wrappers or optional chaining, which
 * don't change what renders.
 */
const unwrap = (node) => {
  while (node && wrapperTypes.has(node.type)) {
    node = node.expression;
  }
  return node;
};

const isWhitespaceText = (node) =>
  node.type === "JSXText" && node.value.trim() === "";

const isEmptyChild = (node) =>
  isWhitespaceText(node) ||
  (node.type === "JSXExpressionContainer" &&
    node.expression.type === "JSXEmptyExpression");

/**
 * Whether an expression renders nothing at all. React skips null,
 * booleans, undefined and the empty string.
 */
const rendersNothing = (node) => {
  node = unwrap(node);
  return (
    (node.type === "Literal" &&
      (node.value === null ||
        typeof node.value === "boolean" ||
        node.value === "")) ||
    (node.type === "Identifier" && node.name === "undefined")
  );
};

/**
 * Whether an expression renders no text a translator would replace:
 * nothing, or whitespace, which still renders a text node but is left
 * alone.
 */
const isNothing = (node) => {
  node = unwrap(node);
  return (
    rendersNothing(node) ||
    (node.type === "Literal" &&
      typeof node.value === "string" &&
      node.value.trim() === "")
  );
};

const isComponentName = (name) => /^[A-Z]/.test(name);

const isFunction = (node) =>
  node.type === "ArrowFunctionExpression" ||
  node.type === "FunctionExpression" ||
  node.type === "FunctionDeclaration";

/**
 * The name of a JSX element, e.g. `Foo` or `Foo.Bar`.
 */
const elementName = (name) => {
  switch (name.type) {
    case "JSXIdentifier":
      return name.name;
    case "JSXMemberExpression":
      return `${elementName(name.object)}.${name.property.name}`;
    default:
      return `${name.namespace.name}:${name.name.name}`;
  }
};

const isFragment = (node) =>
  node.type === "JSXFragment" ||
  (node.type === "JSXElement" &&
    ["Fragment", "React.Fragment"].includes(
      elementName(node.openingElement.name),
    ));

/**
 * The children React places in the same parent: those of fragments are
 * spliced in.
 */
const flatten = (children) =>
  children.flatMap((child) =>
    isFragment(child) ? flatten(child.children) : [child],
  );

/**
 * The name of the function a call invokes, e.g. `f` in `f()` or `a.f()`.
 */
const calleeName = (call) => {
  const callee = unwrap(call.callee);
  if (callee.type === "Identifier") {
    return callee.name;
  }
  if (
    callee.type === "MemberExpression" &&
    callee.property.type === "Identifier"
  ) {
    return callee.property.name;
  }
  return undefined;
};

const isPortal = (node) => {
  node = unwrap(node);
  return node.type === "CallExpression" && calleeName(node) === "createPortal";
};

/**
 * Whether an expression is a number, which always renders as text.
 */
const isNumber = (node) => {
  node = unwrap(node);
  switch (node.type) {
    case "Literal":
      return typeof node.value === "number";
    case "BinaryExpression":
      return ["-", "*", "/", "%"].includes(node.operator);
    case "MemberExpression":
      // Optional chaining can make it undefined, which renders nothing.
      return (
        !node.computed &&
        !node.optional &&
        node.property.type === "Identifier" &&
        node.property.name === "length"
      );
    default:
      return false;
  }
};

/**
 * Whether an expression always renders one text node. React skips an empty
 * string, so that doesn't count.
 */
const isAlwaysText = (node) => {
  node = unwrap(node);
  switch (node.type) {
    case "Literal":
      return (
        (typeof node.value === "string" && node.value !== "") ||
        typeof node.value === "number"
      );
    case "TemplateLiteral":
      return true;
    case "BinaryExpression":
      return node.operator === "+" || isNumber(node);
    case "CallExpression":
      return calleeName(node) === "formatMessage";
    default:
      return isNumber(node);
  }
};

/**
 * Whether an expression never places a node among its siblings: nothing, or
 * a portal, which renders into its own container. A falsy number on the
 * left of `&&` renders as text.
 */
const placesNoNode = (node) => {
  node = unwrap(node);
  switch (node.type) {
    case "ConditionalExpression":
      return placesNoNode(node.consequent) && placesNoNode(node.alternate);
    case "LogicalExpression":
      return node.operator === "&&"
        ? !isNumber(node.left) && placesNoNode(node.right)
        : placesNoNode(node.left) && placesNoNode(node.right);
    default:
      return rendersNothing(node) || isPortal(node);
  }
};

const isConditional = (node) => {
  node = unwrap(node);
  return (
    node.type === "ConditionalExpression" || node.type === "LogicalExpression"
  );
};

/**
 * The value of a JSX attribute: a string, or the expression in braces.
 */
const attributeValue = (attribute) =>
  attribute.value?.type === "JSXExpressionContainer"
    ? unwrap(attribute.value.expression)
    : attribute.value;

const findAttribute = (element, name) =>
  element.openingElement.attributes.find(
    (a) => a.type === "JSXAttribute" && a.name.name === name,
  );

/**
 * The expressions a function returns.
 */
const returnedExpressions = (fn) => {
  if (fn.body.type !== "BlockStatement") {
    return [fn.body];
  }
  const found = [];
  const visit = (node) => {
    if (!node || typeof node.type !== "string") {
      return;
    }
    if (node.type === "ReturnStatement") {
      found.push(node.argument);
      return;
    }
    if (node !== fn.body && isFunction(node)) {
      return;
    }
    for (const key of Object.keys(node)) {
      if (key === "parent") {
        continue;
      }
      const value = node[key];
      if (Array.isArray(value)) {
        value.forEach(visit);
      } else if (value && typeof value.type === "string") {
        visit(value);
      }
    }
  };
  visit(fn.body);
  return found;
};

/**
 * Whether a function defines a component, judging by its name and
 * parameters: a component takes props, plus a ref under `forwardRef`, so a
 * capitalised helper such as `M(x, y)` isn't one.
 */
const isComponent = (fn) => {
  let parent = fn.parent;
  let wrapped = false;
  // forwardRef(function …) / memo(() => …)
  while (parent && parent.type === "CallExpression") {
    parent = parent.parent;
    wrapped = true;
  }
  if (fn.params.length > (wrapped ? 2 : 1)) {
    return false;
  }
  if (fn.id) {
    return isComponentName(fn.id.name);
  }
  return (
    parent?.type === "VariableDeclarator" &&
    parent.id.type === "Identifier" &&
    isComponentName(parent.id.name)
  );
};

/**
 * Whether a node is inside an element marked `translate="no"`, which
 * translators leave alone.
 */
const isUntranslated = (node) => {
  for (let n = node; n; n = n.parent) {
    if (n.type === "JSXElement") {
      const translate = findAttribute(n, "translate");
      const value = translate && attributeValue(translate);
      if (value?.type === "Literal" && value.value === "no") {
        return true;
      }
    }
  }
  return false;
};

/** @type {import("eslint").Rule.RuleModule} */
export default {
  meta: {
    type: "problem",
    docs: {
      description:
        "Wrap text that page translators could make React crash on, e.g. in <TextWrap>",
    },
    schema: [
      {
        type: "object",
        properties: {
          textComponents: { type: "array", items: { type: "string" } },
        },
        additionalProperties: false,
      },
    ],
    defaultOptions: [{ textComponents: ["FormattedMessage"] }],
    messages: {
      sibling:
        "Text after a sibling that can change: wrap it in an element, e.g. <TextWrap>, so a page translator can't crash React.",
      conditional:
        "Conditionally rendered text: wrap it in an element, e.g. <TextWrap>, inside the condition so a page translator can't crash React.",
      returned:
        "Component returns text as its whole output: wrap it in an element, e.g. <TextWrap>, so its callers' siblings can't crash React under a page translator.",
      keys: "Both branches render <{{name}}>, so React patches the text inside it rather than replacing it: give the branches different keys so a page translator can't crash React.",
    },
  },
  create(context) {
    const [{ textComponents }] = context.options;
    const sourceCode = context.sourceCode;

    /**
     * The local definition an identifier refers to: a const's initialiser
     * or a function declaration.
     */
    const resolve = (identifier) => {
      let scope = sourceCode.getScope(identifier);
      while (scope) {
        const variable = scope.set.get(identifier.name);
        if (variable) {
          if (variable.defs.length !== 1) {
            return undefined;
          }
          const def = variable.defs[0];
          // A parameter's def node is its function, so go by the def type.
          if (def.type === "FunctionName") {
            return def.node;
          }
          if (
            def.type === "Variable" &&
            def.parent?.kind === "const" &&
            def.node.id.type === "Identifier"
          ) {
            return unwrap(def.node.init) ?? undefined;
          }
          return undefined;
        }
        scope = scope.upper;
      }
      return undefined;
    };

    /**
     * Whether a rich-text value can render elements: a function or JSX,
     * inline or as a local definition. Other values, including props, are
     * taken to be plain.
     */
    const isRichValue = (value, seen = new Set()) => {
      value = unwrap(value);
      if (value.type === "Identifier") {
        const definition = resolve(value);
        if (definition === undefined || seen.has(definition)) {
          return false;
        }
        seen.add(definition);
        return isRichValue(definition, seen);
      }
      return (
        isFunction(value) ||
        value.type === "JSXElement" ||
        value.type === "JSXFragment"
      );
    };

    /**
     * Whether an element's rich-text `values` are all plain, so the message
     * renders as a single string.
     */
    const hasPlainValues = (element) => {
      if (
        element.openingElement.attributes.some(
          (a) => a.type === "JSXSpreadAttribute",
        )
      ) {
        return false;
      }
      const values = findAttribute(element, "values");
      if (!values) {
        return true;
      }
      const expression = attributeValue(values);
      return (
        expression?.type === "ObjectExpression" &&
        expression.properties.every(
          (p) => p.type === "Property" && !isRichValue(p.value),
        )
      );
    };

    const childrenMayBeText = (children, seen) =>
      children.some((child) => {
        switch (child.type) {
          case "JSXText":
            return !isWhitespaceText(child);
          case "JSXElement":
          case "JSXFragment":
            return mayBeText(child, seen);
          case "JSXExpressionContainer":
            return (
              child.expression.type !== "JSXEmptyExpression" &&
              mayBeText(child.expression, seen)
            );
          default:
            return true;
        }
      });

    /**
     * Whether an expression may render a text node at the top level.
     * `seen` holds the definitions being resolved, to stop cycles.
     */
    const mayBeText = (node, seen = new Set()) => {
      node = unwrap(node);
      if (seen.has(node)) {
        return true;
      }
      seen.add(node);
      try {
        return mayBeTextUnseen(node, seen);
      } finally {
        seen.delete(node);
      }
    };

    const mayBeTextUnseen = (node, seen) => {
      switch (node.type) {
        case "JSXElement":
          return isFragment(node)
            ? childrenMayBeText(node.children, seen)
            : textComponents.includes(elementName(node.openingElement.name));
        case "JSXFragment":
          return childrenMayBeText(node.children, seen);
        case "ConditionalExpression":
          return (
            mayBeText(node.consequent, seen) || mayBeText(node.alternate, seen)
          );
        case "LogicalExpression":
          // A falsy left side renders itself, and 0 renders as text.
          return node.operator === "&&"
            ? isNumber(node.left) || mayBeText(node.right, seen)
            : mayBeText(node.left, seen) || mayBeText(node.right, seen);
        case "Identifier": {
          if (isNothing(node)) {
            return false;
          }
          const definition = resolve(node);
          return definition && !isFunction(definition)
            ? mayBeText(definition, seen)
            : true;
        }
        case "CallExpression": {
          const callee = unwrap(node.callee);
          const name = calleeName(node);
          if (name === "cloneElement" || name === "createPortal") {
            return false;
          }
          // `items.map((item) => <Item key=… />)` renders keyed elements.
          const callback = node.arguments[0];
          if (
            name === "map" &&
            callee.type === "MemberExpression" &&
            callback &&
            isFunction(callback)
          ) {
            return returnsText(callback, seen);
          }
          // A local function that returns JSX.
          if (callee.type === "Identifier") {
            const definition = resolve(callee);
            if (definition && isFunction(definition)) {
              return returnsText(definition, seen);
            }
          }
          return true;
        }
        default:
          return !isNothing(node);
      }
    };

    // A function without a return value renders nothing.
    const returnsText = (fn, seen) =>
      returnedExpressions(fn).some((value) => value && mayBeText(value, seen));

    /**
     * The kind of plain text an expression renders, if it is plain text.
     * React updates a text node in place when a branch swaps it for text of
     * the same kind.
     */
    const textKind = (node) => {
      node = unwrap(node);
      if (isAlwaysText(node)) {
        return "text";
      }
      if (node.type === "JSXElement") {
        const name = elementName(node.openingElement.name);
        if (textComponents.includes(name) && hasPlainValues(node)) {
          return name;
        }
      }
      return undefined;
    };

    /**
     * Whether a conditional swaps plain text for text of the same kind.
     */
    const updatesInPlace = (node) => {
      node = unwrap(node);
      const [a, b] =
        node.type === "ConditionalExpression"
          ? [node.consequent, node.alternate]
          : node.type === "LogicalExpression" && node.operator !== "&&"
            ? [node.left, node.right]
            : [];
      if (!a) {
        return false;
      }
      const kind = textKind(a);
      return kind !== undefined && kind === textKind(b);
    };

    /**
     * The key an element is given, if any. A computed key is returned as
     * its node, so it never equals another branch's key.
     */
    const keyOf = (element) => {
      const attribute = findAttribute(element, "key");
      if (!attribute) {
        return undefined;
      }
      const value = attributeValue(attribute);
      return value?.type === "Literal" ? value.value : attribute;
    };

    /**
     * The element name, when both branches of a ternary are elements that
     * React patches rather than replaces: the same type, not a fragment, and
     * no distinct keys.
     */
    const sharedElement = (node) => {
      node = unwrap(node);
      if (node.type !== "ConditionalExpression") {
        return undefined;
      }
      const a = unwrap(node.consequent);
      const b = unwrap(node.alternate);
      if (a.type !== "JSXElement" || b.type !== "JSXElement" || isFragment(a)) {
        return undefined;
      }
      const name = elementName(a.openingElement.name);
      return name === elementName(b.openingElement.name) &&
        keyOf(a) === keyOf(b)
        ? name
        : undefined;
    };

    /**
     * Whether an expression child keeps the same nodes in place: it always
     * renders text, places nothing, updates its text in place, patches one
     * element, or is an element (possibly through a local constant).
     */
    const staysPut = (expression) => {
      const node = unwrap(expression);
      if (
        isAlwaysText(node) ||
        placesNoNode(node) ||
        updatesInPlace(node) ||
        sharedElement(node) !== undefined
      ) {
        return true;
      }
      const value = node.type === "Identifier" ? resolve(node) : node;
      return value?.type === "JSXElement" && !isFragment(value);
    };

    /**
     * Whether a sibling can be inserted or removed after mount.
     */
    const canChange = (sibling) => {
      if (
        isEmptyChild(sibling) ||
        sibling.type === "JSXText" ||
        sibling.type === "JSXElement"
      ) {
        return false;
      }
      if (sibling.type === "JSXExpressionContainer") {
        return !staysPut(sibling.expression);
      }
      return true;
    };

    const meaningful = (children) => children.filter((c) => !isEmptyChild(c));

    const childTextKind = (child) =>
      child.type === "JSXText"
        ? "text"
        : textKind(
            child.type === "JSXExpressionContainer" ? child.expression : child,
          );

    /**
     * Whether React can patch one child into the other without removing or
     * inserting a node: text of the same kind, or elements of the same type
     * whose children match in turn. Otherwise only identical source counts,
     * as the rule can't see inside components.
     */
    const sameStructure = (a, b) => {
      const kind = childTextKind(a);
      if (kind !== undefined && kind === childTextKind(b)) {
        return true;
      }
      if (a.type === "JSXElement" && b.type === "JSXElement") {
        const name = elementName(a.openingElement.name);
        if (
          name === elementName(b.openingElement.name) &&
          !textComponents.includes(name)
        ) {
          return sameChildren(a.children, b.children);
        }
      }
      return sourceCode.getText(a) === sourceCode.getText(b);
    };

    const sameChildren = (as, bs) => {
      const a = meaningful(flatten(as));
      const b = meaningful(flatten(bs));
      return (
        a.length === b.length &&
        a.every((child, index) => sameStructure(child, b[index]))
      );
    };

    const containsText = (element) =>
      meaningful(flatten(element.children)).some((child) => {
        switch (child.type) {
          case "JSXText":
            return true;
          case "JSXElement":
            return mayBeText(child) || containsText(child);
          case "JSXExpressionContainer":
            return mayBeText(child.expression);
          default:
            return true;
        }
      });

    /**
     * The element name, when a ternary's branches share an element that
     * React will patch and the text inside them differs in structure.
     * Wrapping each branch doesn't help then: the text inside the shared
     * element is still removed or inserted against.
     */
    const patchedWrapper = (node) => {
      const name = sharedElement(node);
      if (name === undefined || textComponents.includes(name)) {
        return undefined;
      }
      const a = unwrap(node.consequent);
      const b = unwrap(node.alternate);
      return (containsText(a) || containsText(b)) &&
        !sameChildren(a.children, b.children)
        ? name
        : undefined;
    };

    const checkChild = (child, siblings) => {
      // React inserts a node before its next sibling, so only a sibling
      // earlier than the text can use the text as a reference.
      const afterChange = siblings
        .slice(0, siblings.indexOf(child))
        .some(canChange);
      switch (child.type) {
        case "JSXText":
          if (!isWhitespaceText(child) && afterChange) {
            context.report({ node: child, messageId: "sibling" });
          }
          return;
        case "JSXElement":
          if (afterChange && mayBeText(child)) {
            context.report({ node: child, messageId: "sibling" });
          }
          return;
        case "JSXExpressionContainer": {
          const expression = child.expression;
          if (expression.type === "JSXEmptyExpression") {
            return;
          }
          if (
            isConditional(expression) &&
            mayBeText(expression) &&
            !updatesInPlace(expression)
          ) {
            context.report({ node: child, messageId: "conditional" });
          } else if (afterChange && mayBeText(expression)) {
            context.report({ node: child, messageId: "sibling" });
          }
          return;
        }
        default:
          return;
      }
    };

    const checkChildren = (node) => {
      // A fragment's children are checked with its parent's.
      const parent = node.parent;
      if (
        (isFragment(node) &&
          (parent.type === "JSXElement" || parent.type === "JSXFragment")) ||
        isUntranslated(node)
      ) {
        return;
      }
      const children = flatten(node.children);
      for (const child of children) {
        checkChild(child, children);
      }
    };

    const checkReturned = (fn, value) => {
      if (value && isComponent(fn) && mayBeText(value)) {
        context.report({ node: value, messageId: "returned" });
      }
    };

    const functionStack = [];
    const enterFunction = (fn) => {
      functionStack.push(fn);
      if (fn.type === "ArrowFunctionExpression" && fn.expression) {
        checkReturned(fn, fn.body);
      }
    };
    const exitFunction = () => functionStack.pop();

    return {
      JSXElement: checkChildren,
      JSXFragment: checkChildren,
      ConditionalExpression(node) {
        const name = patchedWrapper(node);
        if (name && !isUntranslated(node)) {
          context.report({ node, messageId: "keys", data: { name } });
        }
      },
      FunctionDeclaration: enterFunction,
      FunctionExpression: enterFunction,
      ArrowFunctionExpression: enterFunction,
      "FunctionDeclaration:exit": exitFunction,
      "FunctionExpression:exit": exitFunction,
      "ArrowFunctionExpression:exit": exitFunction,
      ReturnStatement(node) {
        const fn = functionStack[functionStack.length - 1];
        if (fn) {
          checkReturned(fn, node.argument);
        }
      },
    };
  },
};
