import fs from 'node:fs';
import path from 'node:path';

const srcFile = path.resolve('dist/shared/markdown.js');
const destDir = path.resolve('public/shared');
const destFile = path.join(destDir, 'markdown.js');

fs.mkdirSync(destDir, { recursive: true });
fs.copyFileSync(srcFile, destFile);
