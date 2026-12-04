# @zikojs/notebook

The notebook follows the host page's `data-theme` (`light` or `dark`) when
available, and otherwise follows the user's system color preference. Choose a
theme when creating a notebook, or change it later:

```js
const notebook = new UINotebook({ theme: "dark" });
notebook.setTheme("light"); // "system", "light", or "dark"
```