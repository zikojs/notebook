
import resolve from '@rollup/plugin-node-resolve';
import commonjs from '@rollup/plugin-commonjs';
import terser from '@rollup/plugin-terser';
import postcss from 'rollup-plugin-postcss';

const input = 'src/index.js';

const plugins = [
  resolve({ browser: true }),
  commonjs(),
  postcss({
    extract: 'style.css',
    minimize: true,
    sourceMap: true
  })
];

export default [
  // ESM
  {
    input,
    output: {
      file: 'dist/index.mjs',
      format: 'es',
      sourcemap: true
    },
    plugins
  },

  // CommonJS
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

  // Browser
  {
    input,
    output: {
      file: 'dist/index.js',
      format: 'iife',
      name: 'Notebook',
      sourcemap: true
    },
    plugins
  },

  // Browser minified
  {
    input,
    output: {
      file: 'dist/index.min.js',
      format: 'iife',
      name: 'Notebook',
      sourcemap: true
    },
    plugins: [...plugins, terser()]
  }
];
