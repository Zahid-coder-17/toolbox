import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const pkgPath = path.join(rootDir, 'node_modules', 'pdfjs-dist', 'package.json');
const srcWorker = path.join(rootDir, 'node_modules', 'pdfjs-dist', 'build', 'pdf.worker.min.mjs');
const srcLicense = path.join(rootDir, 'node_modules', 'pdfjs-dist', 'LICENSE');
const destDir = path.join(rootDir, 'public', 'workers');
const destWorker = path.join(destDir, 'pdf.worker.min.mjs');
const destLicense = path.join(destDir, 'pdf.worker.LICENSE.txt');

if (!fs.existsSync(srcWorker)) {
  throw new Error(`Missing pdfjs-dist worker at ${srcWorker}. Run npm install first.`);
}
if (!fs.existsSync(srcLicense)) {
  throw new Error(`Missing pdfjs-dist LICENSE at ${srcLicense}. Run npm install first.`);
}

const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
fs.mkdirSync(destDir, { recursive: true });
fs.copyFileSync(srcWorker, destWorker);
fs.copyFileSync(srcLicense, destLicense);

const stats = fs.statSync(destWorker);
console.log(`[sync-pdf-worker] Synced pdfjs-dist@${pkg.version} worker (${stats.size} bytes) + LICENSE -> public/workers/`);
