# @zikojs/notebook

The notebook follows the user's system color preference by default. Choose a
theme when creating a notebook, or change it later:

```js
const notebook = new UINotebook({ theme: "dark" });
notebook.setTheme("light"); // "system", "light", or "dark"
```