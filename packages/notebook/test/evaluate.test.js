import assert from "node:assert/strict";
import test from "node:test";

import { evaluateCodeAsync } from "../src/compiler/evaluate.js";

test("imports and declarations are shared between cells", async () => {
  const scope = Object.create(null);
  const importMap = {
    shared: "data:text/javascript,export const value = 42;",
  };

  await evaluateCodeAsync(
    'import { value } from "shared";',
    null,
    { importMap },
    scope,
  );
  await evaluateCodeAsync(
    "const doubled = value * 2;",
    null,
    { importMap },
    scope,
  );

  assert.equal(scope.value, 42);
  assert.equal(scope.doubled, 84);
});
