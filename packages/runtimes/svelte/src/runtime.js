import { mount, unmount } from "svelte";
import * as client from "svelte/internal/client";

export const svelteRuntime = {
  mount,
  unmount,
  client,
};
