// Is everything easy to read, in light and in dark? Contrast is a calculation, so a test can
// check it: https://www.w3.org/TR/WCAG22/#dfn-contrast-ratio
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const css = readFileSync(new URL('../css/style.css', import.meta.url), 'utf8');
const coloursOf = start => {
    const from = css.indexOf(start);
    return Object.fromEntries([...css.slice(from, css.indexOf('}', from)).matchAll(/--([\w-]+): (#[0-9a-f]{6})/g)].map(found => [found[1], found[2]]));
};
const brightness = colour => {
    const [r, g, b] = [1, 3, 5].map(at => parseInt(colour.slice(at, at + 2), 16) / 255)
        .map(part => part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
    const [dark, light] = [brightness(a), brightness(b)].sort((x, y) => x - y);
    return (light + 0.05) / (dark + 0.05);
};

/** The faces of the categories, and the parts of the bar with your money. The same in light and in dark. */
const faces = Object.fromEntries(Object.entries(coloursOf(':root {')).filter(([name]) => ['indigo', 'amber', 'plum', 'teal', 'leaf', 'sky', 'brown', 'slate'].includes(name)));

for (const [name, start] of [['light', ':root {'], ['dark', ':root[data-theme=dark] {']]) {
    test(`everything is easy to read in ${name}`, () => {
        const colours = coloursOf(start);
        for (const text of ['text', 'accent', 'over']) atLeast(7, text, 'press'); // on a grey button
        for (const behind of ['page', 'card', 'soft']) {
            for (const text of ['text', 'muted', 'accent', 'over']) atLeast(7, text, behind);
            for (const shape of ['edge', 'tick']) atLeast(3, shape, behind);
        }
        for (const text of ['text', 'accent']) atLeast(7, text, 'tint');    // on a button, and what you picked
        for (const text of ['text', 'over']) atLeast(7, text, 'over-tint'); // on a warning, and on Delete
        atLeast(7, 'on-accent', 'accent');  // the words on the main button
        for (const bar of ['fill', 'over']) atLeast(3, bar, 'line'); // the filled part of a bar next to the empty part
        Object.assign(colours, {...faces, white: '#ffffff'});
        for (const face of Object.keys(faces)) {
            atLeast(3, face, 'card');
            atLeast(3, 'white', face);
        }

        function atLeast(least, front, behind) {
            const found = contrast(colours[front], colours[behind]);
            assert.ok(found >= least, `${front} on ${behind} is ${found.toFixed(1)}, it has to be ${least} or more`);
        }
    });
}
