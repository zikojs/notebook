import { defineConfig } from 'vite';
import notebookViteResolver from "@zikojs/notebook-vite-resolver"
import { viteSingleFile } from 'vite-plugin-singlefile'

export default defineConfig({
    resolve: {
        dedupe: ["svelte"],
    },
    optimizeDeps: {
        include: [
            "svelte",
            "svelte/internal/client",
        ],
        exclude: ["preact"],
    },
    plugins: [
        notebookViteResolver({
            modules: [
                "ziko",
                "ziko/dom",
                "ziko/hooks",
                "preact",
                "preact/hooks",
                "preact/jsx-runtime",
                "react",
                "react-dom/client",
                "react/jsx-runtime",
                "vue",
                "vanjs-core"
            ]
        }),
        viteSingleFile({
            removeViteModuleLoader: true,
            outputFileName: 'app.html'
        })
    ],
    // build:{
    //     rolldownOptions:{
    //         output:{
    //             codeSplitting : true
    //         }
    //     }
    // }
    build: {
        assetsInlineLimit: Infinity,
        cssCodeSplit: false,
        minify: true
    }
});