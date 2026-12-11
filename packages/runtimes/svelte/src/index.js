import { compile } from "svelte/compiler";
import { svelteRuntime } from "./runtime.js";

import { svelte } from "codemirror-lang-svelte";
// import { oneDark } from "@codemirror/theme-one-dark";


import { tags } from 'ziko/dom'

const resolveModuleSource = (source, context) => {
  if (context.importMap?.[source]) {
    return context.importMap[source];
  }

  if (/^(?:https?:\/\/|data:|blob:)/i.test(source)) {
    return source;
  }

  if (
    source.startsWith(".") ||
    source.startsWith("/") ||
    source.startsWith("#")
  ) {
    return new URL(source, document.baseURI).href;
  }

  return `https://esm.sh/${source}`;
};

const splitImportClause = (clause) => {
  const parts = [];
  let start = 0;
  let braceDepth = 0;

  for (let index = 0; index < clause.length; index += 1) {
    if (clause[index] === "{") {
      braceDepth += 1;
    } else if (clause[index] === "}") {
      braceDepth -= 1;
    } else if (clause[index] === "," && braceDepth === 0) {
      parts.push(clause.slice(start, index).trim());
      start = index + 1;
    }
  }

  parts.push(clause.slice(start).trim());

  return parts.filter(Boolean);
};

const parseImportClause = (clause) => {
  const result = {
    defaultName: null,
    namespaceName: null,
    named: [],
  };

  if (!clause) return result;

  const parts = splitImportClause(clause);

  for (const part of parts) {
    if (part.startsWith("* as ")) {
      result.namespaceName = part.slice(5).trim();
      continue;
    }

    if (part.startsWith("{") && part.endsWith("}")) {
      result.named.push(
        ...part
          .slice(1, -1)
          .split(",")
          .map((binding) => binding.trim())
          .filter(Boolean)
          .map((binding) => {
            const [imported, local = imported] =
              binding.split(/\s+as\s+/).map((name) => name.trim());

            return { imported, local };
          }),
      );
      continue;
    }

    result.defaultName = part;
  }

  return result;
};

const rewriteModuleImports = (code, context) => {
  let index = 0;

  return code.replace(
    /import\s+(?:(.*?)\s+from\s+)?["']([^"']+)["'];?/g,
    (_, clause = "", source) => {
      const moduleName = `__svelteImport_${index++}`;
      const url = JSON.stringify(resolveModuleSource(source, context));
      const lines = [`const ${moduleName} = await import(${url});`];

      if (!clause) return lines.join("\n");

      const {
        defaultName,
        namespaceName,
        named,
      } = parseImportClause(clause);

      if (defaultName) {
        lines.push(`const ${defaultName} = ${moduleName}.default;`);
      }

      if (namespaceName) {
        lines.push(`const ${namespaceName} = ${moduleName};`);
      }

      if (named.length > 0) {
        const bindings = named
          .map(({ imported, local }) =>
            `${JSON.stringify(imported)}: ${local}`
          )
          .join(", ");

        lines.push(`const { ${bindings} } = ${moduleName};`);
      }

      return lines.join("\n");
    },
  );
};


export const SvelteIdentifier = 'svelte'
export const sveltePlugin = ({
  runes = true,
} = {}) => ({
  name: SvelteIdentifier,
  language: svelte(),

  async evaluate(code, context) {
    const { TARGET } = context;
    if (!TARGET) return;

    try {
      // 1. Compile Svelte code
      const result = compile(code, {
        filename: "Component.svelte",
        runes,
        css: "external",
        generate: "client",
      });

      let jsCode = result.js.code;

      // Use the same locally bundled runtime as the compiler output.
      jsCode = jsCode.replace(
        /import\s+\*\s+as\s+\$\s+from\s+['"]svelte\/internal\/client['"];\s*/,
        "const $ = __svelteRuntime__.client;",
      );
      jsCode = jsCode.replace(
        /import\s+['"]svelte\/internal\/(?:flags\/[^'"]+|disclose-version)['"];/g,
        "",
      );
      jsCode = jsCode.replace(
        /\$\.(delegated)\(/g,
        "$.event(",
      );
      jsCode = rewriteModuleImports(jsCode, context);

      // 3. Execute the compiled module with the shared runtime namespace.
      const moduleFactory = Object.getPrototypeOf(async function () {}).constructor(
        "__svelteRuntime__",
        `${jsCode.replace(
          /export\s+default\s+/,
          "return ",
        )}\n`,
      );
      const Component = await moduleFactory(svelteRuntime);

      if (!Component) {
        throw new Error("Svelte component failed to compile or export a default component.");
      }

      // 4. Clean up and mount
      if (TARGET.__svelteInstance) {
        svelteRuntime.unmount(TARGET.__svelteInstance);
        TARGET.__svelteInstance = null;
      }

      TARGET.innerHTML = "";
      const container = tags.div().element;
      TARGET.appendChild(container);

      if (result.css?.code) {
        const style = document.createElement("style");
        style.id = result.css.hash;
        style.textContent = result.css.code;
        container.appendChild(style);
      }

      TARGET.__svelteInstance = svelteRuntime.mount(Component, {
        target: container,
      });

      return TARGET.__svelteInstance;
    } catch (err) {
      tags.pre(`Svelte Error: ${err.message}`).style({
        color : 'red',
        whiteSpace : 'pre-wrap'
      }).mount(TARGET)
      console.error(err);
    }
  },

});