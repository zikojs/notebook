import {
  parse,
  compileScript,
  compileStyle,
  compileTemplate,
} from "@vue/compiler-sfc";
import { vue } from "@codemirror/lang-vue";
import { vueRuntime } from "./runtime.js";

export const VueIdentifier = "vue";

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

  for (const part of splitImportClause(clause)) {
    if (part.startsWith("* as ")) {
      result.namespaceName = part.slice(5).trim();
    } else if (part.startsWith("{") && part.endsWith("}")) {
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
    } else {
      result.defaultName = part;
    }
  }

  return result;
};

const rewriteImports = (code, context) => {
  let index = 0;

  return code.replace(
    /import\s+(?:(.*?)\s+from\s+)?["']([^"']+)["'];?/g,
    (_, clause = "", source) => {
      const moduleName = `__vueImport_${index++}`;
      const lines = source === "vue"
        ? [`const ${moduleName} = __vueRuntime__;`]
        : [
            `const ${moduleName} = await import(${JSON.stringify(
              resolveModuleSource(source, context),
            )});`,
          ];

      if (!clause) return lines.join("\n");

      const { defaultName, namespaceName, named } =
        parseImportClause(clause);

      if (defaultName) {
        lines.push(`const ${defaultName} = ${moduleName}.default;`);
      }

      if (namespaceName) {
        lines.push(`const ${namespaceName} = ${moduleName};`);
      }

      if (named.length > 0) {
        const bindings = named
          .map(({ imported, local }) =>
            `${JSON.stringify(imported)}: ${local}`,
          )
          .join(", ");

        lines.push(`const { ${bindings} } = ${moduleName};`);
      }

      return lines.join("\n");
    },
  );
};

const buildComponent = async (source, context, id) => {
  const { descriptor, errors } = parse(source, {
    filename: "Component.vue",
  });

  if (errors.length > 0) {
    throw errors[0];
  }

  let code;

  if (descriptor.scriptSetup) {
    const compiledScript = compileScript(descriptor, {
      id,
      inlineTemplate: true,
      templateOptions: {
        compilerOptions: {
          bindingMetadata: {},
        },
      },
    });

    code = compiledScript.content;
  } else {
    const scriptCode = descriptor.script?.content ?? "";
    const template = compileTemplate({
      id,
      filename: "Component.vue",
      source: descriptor.template?.content ?? "",
      compilerOptions: {
        bindingMetadata: {},
      },
      scoped: descriptor.styles.some((style) => style.scoped),
    });

    if (template.errors.length > 0) {
      throw template.errors[0];
    }

    code = scriptCode.replace(
      /export\s+default\s+/,
      "const __vueComponentOptions = ",
    );

    if (!code.includes("__vueComponentOptions")) {
      code += "\nconst __vueComponentOptions = {};";
    }

    code += `\n${template.code}\n`;
    code += "\n__vueComponentOptions.render = render;";
    code += `\n__vueComponentOptions.__scopeId = ${JSON.stringify(
      `data-v-${id}`,
    )};`;
    code += "\nexport default __vueComponentOptions;";
  }

  code = rewriteImports(code, context);

  const moduleFactory = Object.getPrototypeOf(async function () {}).constructor(
    "__vueRuntime__",
    `${code.replace(
      /export\s+default\s+/,
      "return ",
    )}\n`,
  );

  return moduleFactory(vueRuntime);
};

export const vuePlugin = () => ({
  name: VueIdentifier,
  language: vue(),

  async evaluate(code, context) {
    const { TARGET } = context;
    if (!TARGET) return;

    try {
      const { descriptor } = parse(code, {
        filename: "Component.vue",
      });
      const id = globalThis.crypto?.randomUUID
        ? `ziko-${globalThis.crypto.randomUUID()}`
        : `ziko-${Math.random().toString(36).slice(2)}`;
      const Component = await buildComponent(code, context, id);

      if (TARGET.__vueApp) {
        TARGET.__vueApp.unmount();
        TARGET.__vueApp = null;
      }

      TARGET.innerHTML = "";
      const container = document.createElement("div");
      TARGET.appendChild(container);

      TARGET.__vueApp = vueRuntime.createApp(Component);
      TARGET.__vueApp.mount(container);

      for (const style of descriptor.styles) {
        if (!style.content.trim()) continue;

        const compiledStyle = compileStyle({
          id,
          filename: "Component.vue",
          source: style.content,
          scoped: style.scoped,
        });

        if (compiledStyle.errors.length > 0) {
          throw compiledStyle.errors[0];
        }

        const styleElement = document.createElement("style");
        styleElement.textContent = compiledStyle.code;
        container.appendChild(styleElement);
      }

      return TARGET.__vueApp;
    } catch (error) {
      const output = document.createElement("pre");
      output.textContent = `Vue Error: ${error.message}`;
      output.style.color = "red";
      output.style.whiteSpace = "pre-wrap";
      TARGET.replaceChildren(output);
      console.error(error);
    }
  },
});
