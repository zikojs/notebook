import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
} from "@codemirror/view";
import { EditorState, Compartment } from "@codemirror/state";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import {
  bracketMatching,
  HighlightStyle,
  indentUnit,
  syntaxHighlighting,
} from "@codemirror/language";
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { javascript } from "@codemirror/lang-javascript";
import { markdown } from "@codemirror/lang-markdown";
import { tags as highlightTags } from "@lezer/highlight";
import { tags } from "ziko/dom";

const { div } = tags;

const getRuntimePlugin = (runtime, runtimePlugins = []) =>
  runtimePlugins.find((plugin) => plugin?.name === runtime);

const languageFor = (type, runtime, runtimePlugins = []) => {
  if (type === "markdown") return markdown();

  const plugin = getRuntimePlugin(runtime, runtimePlugins);

  return plugin?.language ?? javascript();
};

const themeFor = (runtime, runtimePlugins = []) => {
  const plugin = getRuntimePlugin(runtime, runtimePlugins);

  return plugin?.theme ?? [];
};

const syntaxHighlightStyle = HighlightStyle.define([
  { tag: highlightTags.meta, color: "var(--syntax-meta)" },
  {
    tag: highlightTags.link,
    color: "var(--syntax-link)",
    textDecoration: "underline",
  },
  {
    tag: highlightTags.heading,
    color: "var(--syntax-heading)",
    textDecoration: "underline",
    fontWeight: "bold",
  },
  { tag: highlightTags.emphasis, fontStyle: "italic" },
  { tag: highlightTags.strong, fontWeight: "bold" },
  { tag: highlightTags.strikethrough, textDecoration: "line-through" },
  { tag: highlightTags.keyword, color: "var(--syntax-keyword)" },
  {
    tag: [
      highlightTags.atom,
      highlightTags.bool,
      highlightTags.url,
      highlightTags.contentSeparator,
      highlightTags.labelName,
    ],
    color: "var(--syntax-literal)",
  },
  {
    tag: [highlightTags.literal, highlightTags.inserted],
    color: "var(--syntax-number)",
  },
  {
    tag: [highlightTags.string, highlightTags.deleted],
    color: "var(--syntax-string)",
  },
  {
    tag: [
      highlightTags.regexp,
      highlightTags.escape,
      highlightTags.special(highlightTags.string),
    ],
    color: "var(--syntax-special)",
  },
  {
    tag: highlightTags.definition(highlightTags.variableName),
    color: "var(--syntax-definition)",
  },
  {
    tag: highlightTags.local(highlightTags.variableName),
    color: "var(--syntax-variable)",
  },
  {
    tag: [highlightTags.typeName, highlightTags.namespace],
    color: "var(--syntax-type)",
  },
  { tag: highlightTags.className, color: "var(--syntax-class)" },
  {
    tag: [
      highlightTags.special(highlightTags.variableName),
      highlightTags.macroName,
    ],
    color: "var(--syntax-special)",
  },
  {
    tag: highlightTags.definition(highlightTags.propertyName),
    color: "var(--syntax-property)",
  },
  { tag: highlightTags.comment, color: "var(--syntax-comment)" },
  { tag: highlightTags.invalid, color: "var(--syntax-invalid)" },
]);

export function createCodeEditor(app, cellData, actions) {
  const editorDom = div({ class: "input-wrapper" });

  const languageCompartment = new Compartment();
  const themeCompartment = new Compartment();
  const readOnlyCompartment = new Compartment();
  const editableCompartment = new Compartment();

  let view = null;

  const buildPluginKeymap = () => {
    const bindings = [];

    app.codeMirrorPlugins.forEach((plugin) => {
      if (plugin && typeof plugin === "object" && plugin.extraKeys) {
        Object.entries(plugin.extraKeys).forEach(([key, run]) => {
          bindings.push({
            key,
            run: () => {
              run();
              return true;
            },
          });
        });
      }
    });

    return bindings;
  };

  const initEditor = () => {
    if (view) return;

    const shortcutKeymap = keymap.of([
      {
        key: "Ctrl-ArrowDown",
        run: () => actions.moveToAdjacentCell(1),
      },
      {
        key: "Ctrl-ArrowUp",
        run: () => actions.moveToAdjacentCell(-1),
      },
      {
        key: "ArrowDown",
        run: (editorView) => {
          const selection = editorView.state.selection.main;
          const line = editorView.state.doc.lineAt(selection.head);

          if (
            selection.empty &&
            line.number === editorView.state.doc.lines
          ) {
            return actions.moveToAdjacentCell(1);
          }

          return false;
        },
      },
      {
        key: "ArrowUp",
        run: (editorView) => {
          const selection = editorView.state.selection.main;
          const line = editorView.state.doc.lineAt(selection.head);

          if (selection.empty && line.number === 1) {
            return actions.moveToAdjacentCell(-1);
          }

          return false;
        },
      },
      {
        key: "Shift-Enter",
        run: () => {
          actions.runCode(true);
          return true;
        },
      },
      {
        key: "Ctrl-Enter",
        mac: "Cmd-Enter",
        run: () => {
          actions.runCode(false);
          return true;
        },
      },
      {
        key: "Ctrl-Shift-d",
        mac: "Cmd-Shift-d",
        run: () => {
          app.notebookGlobalShortcuts.deleteActive();
          return true;
        },
      },
      {
        key: "Ctrl-Shift-m",
        mac: "Cmd-Shift-m",
        run: () => {
          app.notebookGlobalShortcuts.addMdBelow();
          return true;
        },
      },
      {
        key: "Ctrl-Shift-y",
        mac: "Cmd-Shift-y",
        run: () => {
          app.notebookGlobalShortcuts.addCodeBelow();
          return true;
        },
      },
      indentWithTab,
      ...buildPluginKeymap(),
      ...closeBracketsKeymap,
      ...defaultKeymap,
      ...historyKeymap,
    ]);

    const extraExtensions = Array.isArray(app.codeMirrorConfig)
      ? app.codeMirrorConfig
      : [];

    const state = EditorState.create({
      doc: cellData.code,
      extensions: [
        lineNumbers(),
        highlightActiveLine(),
        EditorView.theme({
          ".cm-scroller, .cm-content, .cm-line, .cm-gutterElement": {
            lineHeight: "17px",
            margin : 0,
          },
          '.cm-gutters': {
            background : 'transparent'
          },
          ".cm-gutterElement":{
            display : 'flex',
            justifyContent : 'center',
            // alignItems : 'center',
            fontFamily : 'cursive',
            fontSize : '.75em'
          }
        }, 
        // { dark : true}
      ),

        history(),
        bracketMatching(),
        closeBrackets(),
        syntaxHighlighting(syntaxHighlightStyle),
        shortcutKeymap,
        EditorView.lineWrapping,
        indentUnit.of("  "),
        EditorState.tabSize.of(2),
        languageCompartment.of(
          languageFor(cellData.type, cellData.runtime, app.runtimePlugins),
        ),

        themeCompartment.of(themeFor(cellData.runtime, app.runtimePlugins)),

        readOnlyCompartment.of(EditorState.readOnly.of(cellData.readonly)),

        editableCompartment.of(EditorView.editable.of(!cellData.readonly)),

        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            cellData.code = update.state.doc.toString();
          }
        }),

        EditorView.domEventHandlers({
          focus: () => {
            actions.setActive();
          },
        }),

        ...extraExtensions,
      ],
    });

    view = new EditorView({
      state,
      parent: editorDom.element,
    });

    const lineHeight = view.defaultLineHeight || 19;

    view.dom.style.minHeight = `${Math.ceil(app.minLines * lineHeight + 8)}px`;

    app.codeMirrorPlugins.forEach((plugin) => {
      if (typeof plugin === "function") {
        plugin(view);
      }
    });

    if (
      app.store.get("activeCellId") === cellData.id &&
      !cellData.readonly
    ) {
      focusEditor();
    }
  };

  const focusEditor = () => {
    view?.contentDOM.focus({ preventScroll: true });
  };

  return {
    dom: editorDom.element,

    getValue: () => (view ? view.state.doc.toString() : cellData.code),

    focusAt: (position) => {
      requestAnimationFrame(() => {
        if (!view) return;

        const cursor = Math.max(
          0,
          Math.min(position, view.state.doc.length),
        );

        view.dispatch({
          selection: { anchor: cursor },
        });
        focusEditor();
      });
    },

    sync: (isActive, isMarkdownView) => {
      if (!isMarkdownView) {
        if (!view) {
          requestAnimationFrame(() => initEditor());
        } else {
          view.dispatch({
            effects: [
              languageCompartment.reconfigure(
                languageFor(
                  cellData.type,
                  cellData.runtime,
                  app.runtimePlugins,
                ),
              ),

              themeCompartment.reconfigure(
                themeFor(cellData.runtime, app.runtimePlugins),
              ),

              readOnlyCompartment.reconfigure(
                EditorState.readOnly.of(cellData.readonly),
              ),

              editableCompartment.reconfigure(
                EditorView.editable.of(!cellData.readonly),
              ),
            ],
          });

          const currentValue = view.state.doc.toString();

          if (currentValue !== cellData.code) {
            view.dispatch({
              changes: {
                from: 0,
                to: currentValue.length,
                insert: cellData.code,
              },
            });
          }
        }

        if (isActive && view && !cellData.readonly) {
          requestAnimationFrame(focusEditor);
        }
      } else if (view) {
        view.destroy();
        view = null;
      }
    },
  };
}
