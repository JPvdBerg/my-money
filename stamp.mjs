// "npm run stamp" gives sw.js a new version when any file of the app changed. Run it before
// you publish. If you forget, the test in test/files.test.js fails and tells you.
import {createHash} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

const folder = import.meta.dirname;
const VERSION = /const VERSION = '.*';/;

/** The files sw.js keeps a copy of. */
export async function keptFiles() {
    const text = await readFile(join(folder, 'sw.js'), 'utf8');
    return [...text.match(/const FILES = \[([^\]]*)]/)[1].matchAll(/'([^']+)'/g)].map(found => found[1]).filter(name => name !== './');
}

/** sw.js as it should be: with a fingerprint of everything it keeps, and of itself. */
export async function stamped() {
    const text = await readFile(join(folder, 'sw.js'), 'utf8');
    const hash = createHash('sha256').update(withoutReturns(text.replace(VERSION, '')));
    for (const name of await keptFiles()) {
        const content = await readFile(join(folder, name));
        hash.update(name.endsWith('.png') ? content : withoutReturns(content.toString()));
    }
    return text.replace(VERSION, `const VERSION = '${hash.digest('hex').slice(0, 10)}';`);
}

// Git may change line endings on Windows. That is not a new version.
const withoutReturns = text => text.replaceAll('\r', '');

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
    await writeFile(join(folder, 'sw.js'), await stamped());
    console.log('sw.js is up to date.');
}
