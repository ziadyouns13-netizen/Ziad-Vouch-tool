// Copies the built single-file page to GL_Sample_Tracer.html (the file the team opens).
import fs from 'node:fs';
const src = 'dist/index.html', dest = 'GL_Sample_Tracer.html';
if (!fs.existsSync(src)) { console.error('Build output not found: ' + src); process.exit(1); }
fs.copyFileSync(src, dest);
console.log(`${dest} updated (${Math.round(fs.statSync(dest).size / 1024)} KB)`);
