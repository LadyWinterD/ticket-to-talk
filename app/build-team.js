// Builds the Custom UI project page into static/team/build.
const esbuild = require('esbuild');
const fs = require('fs');
const out = 'static/team/build';
fs.mkdirSync(out, { recursive: true });
esbuild.buildSync({ entryPoints: ['static/team/src/main.js'], bundle: true, minify: true, format: 'iife', target: 'es2020', outfile: out + '/main.js' });
for (const f of ['index.html', 'style.css']) fs.copyFileSync('static/team/' + f, out + '/' + f);
// Inter, bundled locally (Custom UI cannot load Google Fonts).
fs.copyFileSync('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2', out + '/inter.woff2');
console.log('built', out);
