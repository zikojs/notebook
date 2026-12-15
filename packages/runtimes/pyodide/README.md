# @zikojs/notebook-runtime-pyodide

Run Python cells in the browser with Pyodide.

```sh
pnpm add @zikojs/notebook @zikojs/notebook-runtime-pyodide
```

Register the runtime and select it for Python cells:

```js
import { UINotebook } from "@zikojs/notebook";
import { pyodidePlugin } from "@zikojs/notebook-runtime-pyodide";

const notebook = new UINotebook({
  runtimePlugins: [pyodidePlugin()],
  cells: [
    {
      runtime: "pyodide",
      code: "print('Hello from Python')\n1 + 1",
    },
  ],
});
```

Pyodide is downloaded from jsDelivr the first time a Python cell runs, so the
host page needs network access to that CDN. The runtime keeps Python variables
available across cells in the same notebook. Packages included in the Pyodide
distribution are loaded automatically when imported. For packages from PyPI,
install them with `micropip` in a cell:

```python
import micropip
await micropip.install("some-package")
```

Matplotlib figures created with `plt.show()` are moved into the cell output.

You can provide a different Pyodide release or self-hosted distribution:

```js
pyodidePlugin({
  version: "v314.0.8",
  showNotes: false,
  // Or provide a complete URL instead:
  // indexURL: "/vendor/pyodide/",
});
```
