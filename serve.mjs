// Shows the app on this computer: "node serve.mjs", then open http://localhost:8090
// Only for trying things out. On the internet GitHub Pages does this job.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname, join, normalize} from 'node:path';

const TYPES = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
    '.png': 'image/png', '.webmanifest': 'application/manifest+json'};
const folder = import.meta.dirname;

createServer(async (request, response) => {
    const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    const file = join(folder, normalize(path === '/' ? '/index.html' : path)); // normalize stops ../ tricks
    try {
        if (!TYPES[extname(file)]) throw new Error('not one of ours');
        const content = await readFile(file);
        response.writeHead(200, {'Content-Type': TYPES[extname(file)], 'Cache-Control': 'no-store'}).end(content);
    } catch {
        response.writeHead(404).end('Not found');
    }
}).listen(Number(process.env.PORT ?? 8090), '127.0.0.1', () => console.log('http://localhost:' + (process.env.PORT ?? 8090)));
