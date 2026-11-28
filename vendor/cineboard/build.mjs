// Сборка гибридной доски CineBoard в ОДИН готовый файл для CineFlow.
// React берётся из window.React; perfect-freehand вшивается внутрь (~4 КБ, MIT).
// Запуск из корня репозитория:  node vendor/cineboard/build.mjs
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execSync } from 'child_process';
import { fileURLToPath, pathToFileURL } from 'url';

const VERSION = '1.0.1';
const here = path.dirname(fileURLToPath(import.meta.url));
const srcDir = path.join(here, 'src');

// Ищем локальные esbuild и perfect-freehand (в ~/Projects/doska/node_modules или во временной папке)
const doskaNM = path.join(os.homedir(), 'Projects', 'doska', 'node_modules');
let nmDir = doskaNM;
if (!fs.existsSync(path.join(doskaNM, 'esbuild')) || !fs.existsSync(path.join(doskaNM, 'perfect-freehand'))) {
  const tmp = path.join(os.tmpdir(), 'cf-cineboard-build');
  fs.mkdirSync(tmp, { recursive: true });
  if (!fs.existsSync(path.join(tmp, 'package.json'))) fs.writeFileSync(path.join(tmp, 'package.json'), '{"private":true}');
  execSync('npm i --no-audit --no-fund esbuild perfect-freehand', { cwd: tmp, stdio: 'inherit' });
  nmDir = path.join(tmp, 'node_modules');
}

const esbuild = await import(pathToFileURL(path.join(nmDir, 'esbuild/lib/main.js')).href);

const reactGlobals = {
  name: 'cf-react-globals',
  setup(b) {
    b.onResolve({ filter: /^(react|react-dom|react-dom\/client|react\/jsx-runtime)$/ }, a => ({ path: a.path, namespace: 'cf' }));
    b.onResolve({ filter: /^perfect-freehand$/ }, () => ({ path: path.join(nmDir, 'perfect-freehand/dist/esm/index.mjs') }));
    b.onLoad({ filter: /.*/, namespace: 'cf' }, a => {
      if (a.path === 'react') return { contents: 'module.exports = window.React;', loader: 'js' };
      if (a.path === 'react/jsx-runtime') {
        return {
          contents: `const R = window.React;
            function jsx(t, p, k) { const c = Object.assign({}, p); if (k !== undefined) c.key = k; return R.createElement(t, c); }
            module.exports = { jsx, jsxs: jsx, Fragment: R.Fragment };`,
          loader: 'js',
        };
      }
      return { contents: 'module.exports = window.ReactDOM;', loader: 'js' };
    });
  },
};

const outJs = path.join(here, `cineboard-${VERSION}.min.js`);
const outCss = path.join(here, `cineboard-${VERSION}.css`);

await esbuild.build({
  entryPoints: [path.join(srcDir, 'index.js')],
  bundle: true,
  minify: true,
  format: 'iife',
  globalName: 'CineBoardLib',
  jsx: 'automatic',
  target: ['safari15', 'chrome100'],
  outfile: outJs,
  plugins: [reactGlobals],
  legalComments: 'none',
  banner: { js: `/* CineBoard ${VERSION} — гибридная доска CineFlow Duo (DOM Display P3 + SVG perfect-freehand); React из window.React */` },
});

fs.copyFileSync(path.join(srcDir, 'cineboard.css'), outCss);
console.log('готово:', path.basename(outJs), Math.round(fs.statSync(outJs).size / 1024), 'КБ +', path.basename(outCss), Math.round(fs.statSync(outCss).size / 1024), 'КБ');
