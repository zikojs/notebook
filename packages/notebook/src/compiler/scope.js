const getPatternNames = (pattern) => {
  if (pattern.type === "Identifier") {
    return [pattern.name];
  }

  if (pattern.type === "AssignmentPattern") {
    return getPatternNames(pattern.left);
  }

  if (pattern.type === "RestElement") {
    return getPatternNames(pattern.argument);
  }

  if (pattern.type === "ObjectPattern") {
    return pattern.properties.flatMap((property) =>
      property.type === "RestElement"
        ? getPatternNames(property.argument)
        : getPatternNames(property.value)
    );
  }

  if (pattern.type === "ArrayPattern") {
    return pattern.elements.flatMap((element) =>
      element ? getPatternNames(element) : []
    );
  }

  return [];
};

export const rewriteVariableDeclaration = (
  node,
  code,
) => {
  let replacementCode = "";

  node.declarations.forEach((decl) => {
    const initCode = decl.init
      ? code.slice(decl.init.start, decl.init.end)
      : "undefined";

    if (node.kind === "const") {
      const tempVar = `__const_${decl.start}`;

      if (decl.id.type === "Identifier") {
        const varName = decl.id.name;

        replacementCode +=
          `const ${tempVar} = ${initCode};\n` +
          `__defineConst__(${JSON.stringify(varName)}, ` +
          `() => ${tempVar});\n`;

        return;
      }

      const patternCode = code.slice(decl.id.start, decl.id.end);

      replacementCode +=
        `const ${tempVar} = ${initCode};\n` +
        `const ${patternCode} = ${tempVar};\n`;

      for (const varName of getPatternNames(decl.id)) {
        replacementCode +=
          `__defineConst__(${JSON.stringify(varName)}, ` +
          `() => ${varName});\n`;
      }

      return;
    }

    if (node.kind === "let") {
      if (decl.id.type === "Identifier") {
        replacementCode +=
          `__defineLet__(${JSON.stringify(decl.id.name)}, ` +
          `${initCode});\n`;
        return;
      }

      const tempVar = `__destruct_let_${decl.start}`;
      replacementCode +=
        `(() => { const ${tempVar} = ${initCode}; `;

      if (decl.id.type === "ObjectPattern") {
        decl.id.properties.forEach((prop) => {
          if (prop.value && prop.value.type === "Identifier") {
            const localName = prop.value.name;
            const keyName =
              prop.key.type === "Identifier"
                ? prop.key.name
                : prop.key.value;

            replacementCode +=
              `__defineLet__(${JSON.stringify(localName)}, ` +
              `${tempVar}[${JSON.stringify(keyName)}]); `;
          }
        });
      } else if (decl.id.type === "ArrayPattern") {
        decl.id.elements.forEach((elem, index) => {
          if (elem && elem.type === "Identifier") {
            replacementCode +=
              `__defineLet__(${JSON.stringify(elem.name)}, ` +
              `${tempVar}[${index}]); `;
          }
        });
      }

      replacementCode += `})();\n`;
      return;
    }

    if (decl.id.type === "Identifier") {
      const varName = decl.id.name;

      replacementCode +=
        `__scope__.${varName} = ${initCode};\n`;

      return;
    }

    if (decl.id.type === "ObjectPattern") {
      const tempVar = `__destruct_obj_${decl.start}`;

      replacementCode +=
        `(() => { const ${tempVar} = ${initCode}; `;

      decl.id.properties.forEach((prop) => {
        if (
          prop.value &&
          prop.value.type === "Identifier"
        ) {
          const localName = prop.value.name;

          const keyName =
            prop.key.type === "Identifier"
              ? prop.key.name
              : prop.key.value;

          replacementCode +=
            `__scope__.${localName} = ` +
            `${tempVar}.${keyName}; `;
        }
      });

      replacementCode += `})();\n`;

      return;
    }

    if (decl.id.type === "ArrayPattern") {
      const tempVar = `__destruct_arr_${decl.start}`;

      replacementCode +=
        `(() => { const ${tempVar} = ${initCode}; `;

      decl.id.elements.forEach((elem, index) => {
        if (elem && elem.type === "Identifier") {
          replacementCode +=
            `__scope__.${elem.name} = ` +
            `${tempVar}[${index}]; `;
        }
      });

      replacementCode += `})();\n`;
    }
  });

  return replacementCode;
};

export const rewriteFunctionDeclaration = (
  node,
  code,
) => {
  const name = node.id.name;
  const body = code.slice(node.start, node.end);

  return (
    `__scope__.${name} = ` +
    body.replace(/^function\s+\w+/, "function")
  );
};

export const rewriteClassDeclaration = (
  node,
  code,
) => {
  const name = node.id.name;
  const body = code.slice(node.start, node.end);

  return (
    `__scope__.${name} = ` +
    body.replace(/^class\s+\w+/, "class")
  );
};