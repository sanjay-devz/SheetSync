import { cp, mkdir, rm } from 'node:fs/promises';

await rm('public', { recursive: true, force: true });
await mkdir('public', { recursive: true });
await cp('templates/index.html', 'public/index.html');
await cp('static', 'public/static', { recursive: true });
await cp('manifest.webmanifest', 'public/manifest.webmanifest');
await cp('sw.js', 'public/sw.js');
console.log('Built the private, static Fieldnote app into public/.');
