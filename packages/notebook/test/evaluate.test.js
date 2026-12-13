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

test("rerunning a cell removes imports that are no longer declared", async () => {
  const scope = Object.create(null);
  const importBindings = [];
  const importMap = {
    shared: "data:text/javascript,export const rms = 3; export const mean = 5;",
  };

  await evaluateCodeAsync(
    'import { rms } from "shared";',
    null,
    { importMap, importBindings },
    scope,
  );
  assert.equal(scope.rms, 3);

  await evaluateCodeAsync(
    'import { mean } from "shared";',
    null,
    { importMap, importBindings },
    scope,
  );

  assert.equal("rms" in scope, false);
  assert.equal(scope.mean, 5);
});

test("rerunning a cell clears its timers and event listeners", async () => {
  const scope = Object.create(null);
  const cleanup = [];

  await evaluateCodeAsync(
    `
      const target = new EventTarget();
      const calls = { interval: 0, listener: 0 };
    `,
    null,
    { cleanup },
    scope,
  );

  const runInteractiveCode = () =>
    evaluateCodeAsync(
      `
        setInterval(() => calls.interval++, 100);
        target.addEventListener("change", () => calls.listener++);
      `,
      null,
      { cleanup },
      scope,
    );

  await runInteractiveCode();
  await runInteractiveCode();
  scope.target.dispatchEvent(new Event("change"));

  await new Promise((resolve) => setTimeout(resolve, 130));

  assert.deepEqual(scope.calls, {
    interval: 1,
    listener: 1,
  });
});

test("const variables cannot be reassigned", async () => {
  const scope = Object.create(null);

  await evaluateCodeAsync(
    "const immutable = 10;",
    null,
    {},
    scope,
  );

  await assert.rejects(
    evaluateCodeAsync(
      "immutable = 11;",
      null,
      {},
      scope,
    ),
    /Assignment to constant variable "immutable"/,
  );

  assert.equal(scope.immutable, 10);
});
