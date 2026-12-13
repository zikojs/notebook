import { transformImportsAndScope } from "./transform.js";
import { Console as _Console } from '@zikojs/console/no-css'
import { tags } from 'ziko/dom'
const { div } = tags

const lexicalBindingsByScope = new WeakMap();

const Console = {
  log : (...args) => div(_Console.log(...args)),
  table : (...args) => div(_Console.table(...args)),
  warn : (...args) => div(_Console.warn(...args)),
  error : (...args) => div(_Console.error(...args))
}

const runCleanup = (cleanup) => {
  if (!cleanup) return;

  for (const dispose of cleanup.splice(0)) {
    dispose();
  }
};

const descriptorsMatch = (left, right) => {
  if (!left || !right) return left === right;

  return (
    left.configurable === right.configurable &&
    left.enumerable === right.enumerable &&
    left.writable === right.writable &&
    Object.is(left.value, right.value) &&
    left.get === right.get &&
    left.set === right.set
  );
};

const clearBindings = (scope, bindings) => {
  if (!bindings) return;

  for (const { name, descriptor } of bindings.splice(0)) {
    if (
      descriptorsMatch(
        descriptor,
        Object.getOwnPropertyDescriptor(scope, name),
      )
    ) {
      delete scope[name];
    }
  }
};

const clearLexicalBindings = (scope, bindings, lexicalBindings) => {
  if (!bindings) return;

  for (const binding of bindings.splice(0)) {
    if (lexicalBindings.get(binding.name) !== binding) continue;

    const descriptor = Object.getOwnPropertyDescriptor(
      scope,
      binding.name,
    );
    const matches =
      binding.kind === "let"
        ? descriptor &&
          descriptor.configurable === binding.descriptor.configurable &&
          descriptor.enumerable === binding.descriptor.enumerable &&
          descriptor.writable === binding.descriptor.writable &&
          typeof descriptor.get === "undefined"
        : descriptorsMatch(binding.descriptor, descriptor);

    if (matches) {
      delete scope[binding.name];
      lexicalBindings.delete(binding.name);
    }
  }
};

const registerLexicalBinding = (
  scope,
  lexicalBindings,
  bindings,
  name,
  kind,
  descriptor,
) => {
  if (lexicalBindings.has(name)) {
    throw new SyntaxError(
      `Identifier '${name}' has already been declared.`,
    );
  }

  const binding = { name, kind, descriptor };
  lexicalBindings.set(name, binding);
  if (bindings) bindings.push(binding);
};

const assertLexicalBindingAvailable = (lexicalBindings, name) => {
  if (lexicalBindings.has(name)) {
    throw new SyntaxError(
      `Identifier '${name}' has already been declared.`,
    );
  }
};

const createTrackedRuntime = (cleanup) => {
  const trackedSetInterval = (...args) => {
    const id = globalThis.setInterval(...args);
    cleanup.push(() => globalThis.clearInterval(id));
    return id;
  };

  const trackedSetTimeout = (...args) => {
    const id = globalThis.setTimeout(...args);
    cleanup.push(() => globalThis.clearTimeout(id));
    return id;
  };

  const trackedRequestAnimationFrame = (...args) => {
    if (typeof globalThis.requestAnimationFrame !== "function") {
      return undefined;
    }

    const id = globalThis.requestAnimationFrame(...args);
    cleanup.push(() => globalThis.cancelAnimationFrame(id));
    return id;
  };

  return {
    setInterval: trackedSetInterval,
    setTimeout: trackedSetTimeout,
    requestAnimationFrame: trackedRequestAnimationFrame,
  };
};

const trackEventListeners = async (cleanup, execute) => {
  if (
    typeof globalThis.EventTarget !== "function" ||
    typeof globalThis.EventTarget.prototype.addEventListener !== "function"
  ) {
    return execute();
  }

  const originalAddEventListener =
    globalThis.EventTarget.prototype.addEventListener;

  globalThis.EventTarget.prototype.addEventListener =
    function trackedAddEventListener(type, listener, options) {
      originalAddEventListener.call(this, type, listener, options);
      cleanup.push(() =>
        this.removeEventListener(type, listener, options)
      );
    };

  try {
    return await execute();
  } finally {
    globalThis.EventTarget.prototype.addEventListener =
      originalAddEventListener;
  }
};

export const evaluateCodeAsync = async (
  code,
  TARGET,
  {
    importMap = {},
    plugins = [],
    runtime = null,
    cdnFallback = true,
    cleanup = null,
    importBindings = null,
    constBindings = null,
    letBindings = null,
  } = {},
  scope,
) => {
  const validScope = scope || Object.create(null);
  const cellCleanup = cleanup || [];
  let lexicalBindings = lexicalBindingsByScope.get(validScope);
  if (!lexicalBindings) {
    lexicalBindings = new Map();
    lexicalBindingsByScope.set(validScope, lexicalBindings);
  }

  const defineConst = (name, getValue) => {
    assertLexicalBindingAvailable(lexicalBindings, name);
    Object.defineProperty(validScope, name, {
      configurable: true,
      enumerable: true,
      get: getValue,
      set() {
        throw new TypeError(
          `Assignment to constant variable "${name}".`
        );
      },
    });
    registerLexicalBinding(
      validScope,
      lexicalBindings,
      constBindings,
      name,
      "const",
      Object.getOwnPropertyDescriptor(validScope, name),
    );
  };
  const defineLet = (name, value) => {
    assertLexicalBindingAvailable(lexicalBindings, name);
    Object.defineProperty(validScope, name, {
      configurable: true,
      enumerable: true,
      writable: true,
      value,
    });
    registerLexicalBinding(
      validScope,
      lexicalBindings,
      letBindings,
      name,
      "let",
      Object.getOwnPropertyDescriptor(validScope, name),
    );
  };

  validScope.console = Console;
  runCleanup(cellCleanup);
  clearBindings(validScope, importBindings);
  clearLexicalBindings(validScope, constBindings, lexicalBindings);
  clearLexicalBindings(validScope, letBindings, lexicalBindings);

  const context = {
    TARGET,
    scope: validScope,
    importMap,
    plugins,
    runtime,
    cdnFallback
  };

  const selectedPlugin = plugins.find(
    p => p.name === runtime,
  );

  // Runtime-specific evaluator
  if (
    selectedPlugin &&
    selectedPlugin.evaluate
  ) {
    return await selectedPlugin.evaluate(
      code,
      context,
    );
  }

  let compiledCode = code;

  for (const plugin of plugins) {
    if (
      selectedPlugin &&
      plugin.name !== runtime
    ) {
      continue;
    }

    if (plugin.transform) {
      compiledCode = await plugin.transform(
        compiledCode,
        context,
      );
    }
  }

  const currentImportNames = [];
  compiledCode = await transformImportsAndScope(
    compiledCode,
    {
      importMap,
      plugins,
      cdnFallback,
      importBindings: currentImportNames,
    },
  );
  const previousDescriptors = new Map(
    currentImportNames.map((name) => [
      name,
      Object.getOwnPropertyDescriptor(validScope, name),
    ]),
  );

  const runCell = new Function(
    "TARGET",
    "__scope__",
    "__defineConst__",
    "__defineLet__",
    "setInterval",
    "setTimeout",
    "requestAnimationFrame",
    `
    // Bind the active TARGET for this cell evaluation
    if (typeof __Ziko__ !== "undefined" && __Ziko__.__Config__) {
      __Ziko__.__Config__.default.target = TARGET;
      __Ziko__.__Config__.default.autoMount = true;
    }



    return (async () => {
      with (__scope__) {
        return await (async () => {
          ${compiledCode}
        })();
      }
    })();
    `,
  );

  const runtimeGlobals = createTrackedRuntime(cellCleanup);

  let result;
  try {
    result = await trackEventListeners(
      cellCleanup,
      () => runCell(
        TARGET,
        validScope,
        defineConst,
        defineLet,
        runtimeGlobals.setInterval,
        runtimeGlobals.setTimeout,
        runtimeGlobals.requestAnimationFrame,
      ),
    );
  } finally {
    if (importBindings) {
      for (const name of currentImportNames) {
        const descriptor = Object.getOwnPropertyDescriptor(
          validScope,
          name,
        );

        if (
          !descriptorsMatch(
            previousDescriptors.get(name),
            descriptor,
          )
        ) {
          importBindings.push({ name, descriptor });
        }
      }
    }
  }

  for (const plugin of plugins) {
    if (
      selectedPlugin &&
      plugin.name !== runtime
    ) {
      continue;
    }

    if (plugin.afterEvaluate) {
      result = await plugin.afterEvaluate(
        result,
        context,
      );
    }
  }

  return result;
};