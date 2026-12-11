import { transformImportsAndScope } from "./transform.js";
import { Console as _Console } from '@zikojs/console/no-css'
import { tags } from 'ziko/dom'
const { div } = tags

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
  } = {},
  scope,
) => {
  const validScope = scope || Object.create(null);
  const cellCleanup = cleanup || [];
  const defineConst = (name, getValue) =>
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

  validScope.console = Console;
  runCleanup(cellCleanup);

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

  compiledCode = await transformImportsAndScope(
    compiledCode,
    {
      importMap,
      plugins,
      cdnFallback,
    },
  );

  const runCell = new Function(
    "TARGET",
    "__scope__",
    "__defineConst__",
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

  let result = await trackEventListeners(
    cellCleanup,
    () => runCell(
      TARGET,
      validScope,
      defineConst,
      runtimeGlobals.setInterval,
      runtimeGlobals.setTimeout,
      runtimeGlobals.requestAnimationFrame,
    ),
  );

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