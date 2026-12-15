import { python } from "@codemirror/lang-python";
import { tags } from "ziko/dom";

const { pre } = tags;

const DEFAULT_PYODIDE_VERSION = "v314.0.8";
const runtimeCache = new Map();

const createRuntimeState = (indexURL) => {
  const state = {
    namespaces: new WeakMap(),
    queue: Promise.resolve(),
    activeOutput: null,
  };
  const moduleURL = new URL("pyodide.mjs", indexURL).href;

  state.pyodidePromise = import(/* @vite-ignore */ moduleURL)
    .then(({ loadPyodide }) => loadPyodide({ indexURL }))
    .then((pyodide) => {
      pyodide.setStdout({
        batched: (line) => {
          if (state.activeOutput) {
            state.activeOutput.stdout.push(line);
          } else {
            console.log(line);
          }
        },
      });
      pyodide.setStderr({
        batched: (line) => {
          if (state.activeOutput) {
            state.activeOutput.stderr.push(line);
          } else {
            console.error(line);
          }
        },
      });

      return pyodide;
    })
    .catch((error) => {
      runtimeCache.delete(indexURL);
      throw error;
    });

  return state;
};

const getRuntimeState = (indexURL) => {
  let state = runtimeCache.get(indexURL);

  if (!state) {
    state = createRuntimeState(indexURL);
    runtimeCache.set(indexURL, state);
  }

  return state;
};

const appendOutput = (target, channel, lines) => {
  if (!target || lines.length === 0) return;

  pre(
    { class: `pyodide-output pyodide-output-${channel}` },
    lines.join("\n"),
  ).mount(target);
};

const appendCapturedOutput = (target, output) => {
  appendOutput(target, "note", output.notes);
  appendOutput(target, "stdout", output.stdout);
  appendOutput(target, "stderr", output.stderr);
};

const observeAddedElements = () => {
  const body = document.body;
  if (!body || typeof MutationObserver !== "function") {
    return () => [];
  }

  const addedElements = new Set();
  const collectAddedElements = (records) => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node.nodeType === 1) {
          addedElements.add(node);
        }
      }
    }
  };
  const observer = new MutationObserver(collectAddedElements);

  observer.observe(body, { childList: true, subtree: true });

  return () => {
    collectAddedElements(observer.takeRecords());
    observer.disconnect();

    return [...addedElements].filter((element) => {
      for (
        let parent = element.parentElement;
        parent;
        parent = parent.parentElement
      ) {
        if (addedElements.has(parent)) return false;
      }

      return true;
    });
  };
};

const mountCapturedElements = (target, elements) => {
  if (!target) return;

  for (const element of elements) {
    if (!target.contains(element)) {
      target.appendChild(element);
    }
  }
};

const displayResult = (pyodide, result) => {
  if (result === undefined || result === null) return null;

  if (result instanceof pyodide.ffi.PyProxy) {
    try {
      return result.toString();
    } finally {
      result.destroy();
    }
  }

  return String(result);
};

export const PyodideIdentifier = "pyodide";

export const pyodidePlugin = ({
  version = DEFAULT_PYODIDE_VERSION,
  indexURL = `https://cdn.jsdelivr.net/pyodide/${version}/full/`,
  showNotes = true,
} = {}) => {
  const normalizedIndexURL = indexURL.endsWith("/")
    ? indexURL
    : `${indexURL}/`;
  const resolvedIndexURL = new URL(
    normalizedIndexURL,
    document.baseURI,
  ).href;

  return {
    name: PyodideIdentifier,
    language: python(),

    evaluate(code, context) {
      const state = getRuntimeState(resolvedIndexURL);
      const run = state.queue.then(async () => {
        const pyodide = await state.pyodidePromise;
        const { scope, TARGET } = context;
        let globals = state.namespaces.get(scope);

        if (!globals) {
          globals = pyodide.runPython("dict()");
          state.namespaces.set(scope, globals);
        }

        const output = {
          notes: [],
          stdout: [],
          stderr: [],
        };
        state.activeOutput = output;

        let result;
        let getAddedElements;
        try {
          await pyodide.loadPackagesFromImports(code, {
            messageCallback: (message) => {
              if (showNotes) output.notes.push(message);
            },
            errorCallback: (message) => output.stderr.push(message),
          });
          getAddedElements = observeAddedElements();
          result = await pyodide.runPythonAsync(code, {
            globals,
            locals: globals,
          });
        } catch (error) {
          const addedElements = getAddedElements?.() ?? [];
          appendCapturedOutput(TARGET, output);
          mountCapturedElements(TARGET, addedElements);
          throw error;
        } finally {
          state.activeOutput = null;
        }

        const addedElements = getAddedElements?.() ?? [];
        appendCapturedOutput(TARGET, output);
        mountCapturedElements(TARGET, addedElements);

        const displayedResult = displayResult(pyodide, result);
        if (displayedResult !== null) {
          appendOutput(TARGET, "result", [displayedResult]);
        }
      });

      state.queue = run.then(
        () => undefined,
        () => undefined,
      );

      return run;
    },
  };
};
