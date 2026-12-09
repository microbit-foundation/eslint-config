/**
 * (c) 2026, Micro:bit Educational Foundation and contributors
 *
 * SPDX-License-Identifier: MIT
 */

/**
 * Page translators such as Google Translate replace text nodes with their
 * own elements. React still holds the originals, so when it later removes
 * one, or inserts a sibling before one, the browser throws `NotFoundError`
 * and the app crashes. The fix is to render such text inside an element
 * (`TextWrap` from `@microbit/ui`), which React removes and inserts against
 * as a whole.
 *
 * The rule can't see types, so a child expression is assumed to be text
 * (`children`, a ReactNode prop, `formatMessage()`) unless it is JSX, or a
 * local constant or function that evaluates to JSX. Elements of the
 * components named in `textComponents` (default `FormattedMessage`) are text
 * too. It reports:
 *
 * - text after a sibling that can be inserted or removed: an expression or
 *   fragment. A later sibling is harmless, as React appends it or inserts
 *   it before something else;
 * - text rendered conditionally, even as the only child, unless both
 *   branches are plain text of the same kind, which React updates in place;
 * - a component that returns text as its whole output, which moves the
 *   problem to every caller;
 * - a ternary between two elements of the same type whose text differs in
 *   structure, without distinct keys: React patches the shared element, so
 *   wrapping each branch alone doesn't help.
 *
 * Elements are trusted to stay put: the last check keeps each component
 * responsible for its own text. Expressions that always render text (a
 * literal, template literal, arithmetic, `.length` or `formatMessage()`)
 * stay put too,
 * and a portal places nothing among its siblings. Anything inside an
 * element marked `translate="no"` is skipped, as translators leave it alone.
 */

const isWhitespaceText = (node) =>
  node.type === "JSXText" && node.value.trim() === "";

const isEmptyChild = (node) =>
  isWhitespaceText(node) ||
  (node.type === "JSXExpressionContainer" &&
    node.expression.type === "JSXEmptyExpression");

const isNothing = (node) =>
  (node.type === "Literal" &&
    (node.value === null ||
      typeof node.value === "boolean" ||
      (typeof node.value === "string" && node.value.trim() === ""))) ||
  (node.type === "Identifier" && node.name === "undefined");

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

/**
 * The name of the function a call invokes, e.g. `f` in `f()` or `a.f()`.
 */
const calleeName = (call) => {
  const callee = call.callee;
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

const isPortal = (node) =>
  node.type === "CallExpression" && calleeName(node) === "createPortal";

/**
 * Whether an expression always renders one text node. React skips an empty
 * string, so that doesn't count.
 */
const isAlwaysText = (node) => {
  switch (node.type) {
    case "Literal":
      return (
        (typeof node.value === "string" && node.value !== "") ||
        typeof node.value === "number"
      );
    case "TemplateLiteral":
      return true;
    case "BinaryExpression":
      return ["+", "-", "*", "/", "%"].includes(node.operator);
    case "MemberExpression":
      return (
        !node.computed &&
        !node.optional &&
        node.property.type === "Identifier" &&
        node.property.name === "length"
      );
    case "CallExpression":
      return calleeName(node) === "formatMessage";
    default:
      return false;
  }
};

/**
 * Whether an expression never places a node among its siblings: nothing, or
 * a portal, which renders into its own container.
 */
const placesNoNode = (node) => {
  switch (node.type) {
    case "ConditionalExpression":
      return placesNoNode(node.consequent) && placesNoNode(node.alternate);
    case "LogicalExpression":
      return node.operator === "&&"
        ? placesNoNode(node.right)
        : placesNoNode(node.left) && placesNoNode(node.right);
    default:
      return isNothing(node) || isPortal(node);
  }
};

/**
 * Whether an element's rich-text `values` are all plain, so the message
 * renders as a single string. Functions and JSX render elements.
 */
const hasPlainValues = (element) => {
  const attributes = element.openingElement.attributes;
  if (attributes.some((a) => a.type === "JSXSpreadAttribute")) {
    return false;
  }
  const values = attributes.find((a) => a.name.name === "values");
  if (!values) {
    return true;
  }
  const expression =
    values.value?.type === "JSXExpressionContainer"
      ? values.value.expression
      : undefined;
  return (
    expression?.type === "ObjectExpression" &&
    expression.properties.every(
      (p) =>
        p.type === "Property" &&
        !isFunction(p.value) &&
        p.value.type !== "JSXElement" &&
        p.value.type !== "JSXFragment",
    )
  );
};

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
          if (def.node.type === "FunctionDeclaration") {
            return def.node;
          }
          if (
            def.node.type === "VariableDeclarator" &&
            def.parent?.kind === "const" &&
            def.node.id.type === "Identifier"
          ) {
            return def.node.init ?? undefined;
          }
          return undefined;
        }
        scope = scope.upper;
      }
      return undefined;
    };

    /**
     * Whether an expression may render a text node at the top level.
     * `seen` stops cycles through local definitions.
     */
    const mayBeText = (node, seen = new Set()) => {
      if (seen.has(node)) {
        return true;
      }
      seen.add(node);
      switch (node.type) {
        case "JSXElement":
          return textComponents.includes(elementName(node.openingElement.name));
        case "JSXFragment":
          return node.children.some(
            (child) =>
              (child.type === "JSXText" && !isWhitespaceText(child)) ||
              (child.type === "JSXElement" && mayBeText(child, seen)) ||
              (child.type === "JSXExpressionContainer" &&
                child.expression.type !== "JSXEmptyExpression" &&
                mayBeText(child.expression, seen)),
          );
        case "ConditionalExpression":
          return (
            mayBeText(node.consequent, seen) || mayBeText(node.alternate, seen)
          );
        case "LogicalExpression":
          return node.operator === "&&"
            ? mayBeText(node.right, seen)
            : mayBeText(node.left, seen) || mayBeText(node.right, seen);
        // `items?.map(…)`
        case "ChainExpression":
          return mayBeText(node.expression, seen);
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
          const callee = node.callee;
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

    const returnsText = (fn, seen) => {
      const returned = returnedExpressions(fn);
      return (
        returned.length === 0 ||
        returned.some((value) => !value || mayBeText(value, seen))
      );
    };

    /**
     * Whether a sibling can be inserted or removed after mount. Elements,
     * literal text and expressions that always render text stay put; other
     * expressions and fragments can come and go.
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
        const expression = sibling.expression;
        return !isAlwaysText(expression) && !placesNoNode(expression);
      }
      return true;
    };

    /**
     * The kind of plain text an expression renders, if it is plain text.
     * React updates a text node in place when a branch swaps it for text of
     * the same kind.
     */
    const textKind = (node) => {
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

    const updatesInPlace = (expression) => {
      if (expression.type !== "ConditionalExpression") {
        return false;
      }
      const kind = textKind(expression.consequent);
      return kind !== undefined && kind === textKind(expression.alternate);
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
      const a = meaningful(as);
      const b = meaningful(bs);
      return (
        a.length === b.length &&
        a.every((child, index) => sameStructure(child, b[index]))
      );
    };

    const containsText = (element) =>
      meaningful(element.children).some((child) => {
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
     * The key an element is given, if any. A computed key is returned as
     * its node, so it never equals another branch's key.
     */
    const keyOf = (element) => {
      const attribute = element.openingElement.attributes.find(
        (a) => a.type === "JSXAttribute" && a.name.name === "key",
      );
      if (!attribute) {
        return undefined;
      }
      const value =
        attribute.value?.type === "JSXExpressionContainer"
          ? attribute.value.expression
          : attribute.value;
      return value?.type === "Literal" ? value.value : attribute;
    };

    /**
     * The element name, when a ternary's branches are elements of the same
     * type that React will patch rather than replace, and the text inside
     * them differs in structure. Wrapping each branch doesn't help then: the
     * text inside the shared element is still removed or inserted against.
     */
    const patchedWrapper = (node) => {
      const { consequent: a, alternate: b } = node;
      if (a.type !== "JSXElement" || b.type !== "JSXElement") {
        return undefined;
      }
      const name = elementName(a.openingElement.name);
      if (
        name !== elementName(b.openingElement.name) ||
        textComponents.includes(name) ||
        keyOf(a) !== keyOf(b)
      ) {
        return undefined;
      }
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
          const isConditional =
            expression.type === "ConditionalExpression" ||
            (expression.type === "LogicalExpression" &&
              expression.operator === "&&");
          if (
            isConditional &&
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

    /**
     * Whether a node is inside an element marked `translate="no"`, which
     * translators leave alone.
     */
    const isUntranslated = (node) => {
      for (let n = node; n; n = n.parent) {
        if (
          n.type === "JSXElement" &&
          n.openingElement.attributes.some(
            (a) =>
              a.type === "JSXAttribute" &&
              a.name.name === "translate" &&
              a.value?.type === "Literal" &&
              a.value.value === "no",
          )
        ) {
          return true;
        }
      }
      return false;
    };

    const checkChildren = (node) => {
      if (isUntranslated(node)) {
        return;
      }
      for (const child of node.children) {
        checkChild(child, node.children);
      }
    };

    // A fragment around one text-like child returns that child as is.
    const isSingleTextChild = (fragment) => {
      const children = fragment.children.filter((c) => !isEmptyChild(c));
      return (
        children.length === 1 &&
        (children[0].type === "JSXElement"
          ? mayBeText(children[0])
          : children[0].type === "JSXExpressionContainer" &&
            mayBeText(children[0].expression))
      );
    };

    const checkReturned = (fn, value) => {
      if (!value || !isComponent(fn)) {
        return;
      }
      const returnsBareText =
        value.type === "JSXFragment"
          ? isSingleTextChild(value)
          : mayBeText(value);
      if (returnsBareText) {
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
