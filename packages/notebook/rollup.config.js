
import resolve from '@rollup/plugin-node-resolve';
import commonjs from '@rollup/plugin-commonjs';
import terser from '@rollup/plugin-terser';
import postcss from 'rollup-plugin-postcss';

const input = 'src/index.js';

const css = postcss({
  extract: 'style.css',
  minimize: true,
  sourceMap: true,
  extensions: ['.css'],
  modules: false
});

const plugins = [
  resolve({
    browser: true,
    extensions: ['.mjs', '.js', '.json', '.css']
  }),
  commonjs(),
  css
];

export default [
  {
    input,
    output: {
      file: 'dist/index.mjs',
      format: 'es',
      sourcemap: true
    },
    plugins
  },
  {
    input,
    output: {
      file: 'dist/index.cjs',
      format: 'cjs',
      exports: 'named',
      sourcemap: true
    },
    plugins
  },
  {
    input,
    output: {
      file: 'dist/index.js',
      format: 'iife',
      name: 'MyLibrary',
      sourcemap: true
    },
    plugins
  },
  {
    input,
    output: {
      file: 'dist/index.min.js',
      format: 'iife',
      name: 'Notebook',
      sourcemap: true
    },
    plugins: [
      ...plugins,
      terser()
    ]
  }
];
