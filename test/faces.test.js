// The small pictures in front of the rows, and whether the number on the Budget tab adds up with its bar.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {face, place} from '../js/faces.js';
import {KNOWN_SHOPS, STARTER_BILLS, STARTERS} from '../js/rules.js';
import {forecast} from '../js/engine.js';
import {makeBook} from '../js/book.js';
import {budget} from '../js/pages.js';
import {daily, everyday, example, fromBank, PAID} from './made-up.js';

const code = readFileSync(new URL('../js/faces.js', import.meta.url), 'utf8');

test('every category the app comes with has a picture', () => {
    for (const name of [...Object.keys(KNOWN_SHOPS), ...STARTERS, ...STARTER_BILLS]) assert.match(String(face(name)), /<svg.*d="M/, name);
});

test('the longest word in a name decides, and words count as a whole', () => {
    assert.equal(String(face('Credit card fees')), String(face('Card')));
    assert.notEqual(String(face('Car')), String(face('Card')));
    assert.equal(String(face('  groceries ')), String(face('GROCERIES')));
});

test('a name that nobody knows gets its first letter, always in the same colour', () => {
    assert.match(String(face('Zumba')), /class="face \w+".*>Z<\/span>/);
    assert.equal(String(face('Zumba')), String(face('zumba')));
    assert.match(String(face('<b>')), />&lt;<\/span>/);
    assert.match(String(face('')), />\?<\/span>/);
});

test('every picture exists and is used', () => {
    const drawn = [...code.matchAll(/^ {4}(\w+): 'M/gm)].map(found => found[1]);
    const used = new Set([...code.replace(/const FREE.*/, '').matchAll(/\['([a-z]+)', '[a-z]+'/g)].map(found => found[1]));
    assert.deepEqual(drawn.filter(name => !used.has(name)), []);
    assert.deepEqual([...used].filter(name => !drawn.includes(name)), []);
    assert.match(String(place('bills')), /class="face indigo".*<svg/);
});

test('what is left and what is used always make the whole budget', () => {
    const {docs} = example({
        rows: fromBank(1000, ['2030-04-25', 'ACME SALARY', 20000], ['2030-05-02', 'ENGEN', -1700.6], ['2030-05-04', 'TOY', -80.3], ['2030-05-05', 'CARDPAY', -900], PAID,
            ['2030-05-26', 'ENGEN', -1600.55], ['2030-05-28', 'TOY', -300.6], ['2030-05-29', 'CARDPAY', -4000.4], ['2030-06-01', 'HAT', -99.99]),
        rules: [['ENGEN', 'Fuel'], ['TOY', 'Games'], ['CARDPAY', 'Card'], ['HAT', 'Clothes']],
        budgets: [everyday('Card', 3000), everyday('Fuel', 1500), daily('Groceries', 100, '2030-06-10'), {...everyday('Games', 1000), skipped: ['2030-05-24']}, everyday('Clothes', 400)],
        paydays: ['2030-04-25', '2030-05-24', '2030-06-25'],
        card: {limit: 1500000, before: 1200050, from: '2030-05-20', rate: null, category: 'Card'},
    });
    const book = makeBook(docs, '2030-06-03');
    let seen = 0;
    for (const pay of book.pays) {
        const drawn = String(budget({docs, book, now: forecast(book), params: {pay: pay.start}, view: 0, store: {name: null}}));
        const [, number, word] = drawn.match(/class="figure"[^>]*><span>R([\d ,]+)<\/span> <em class="[^"]*">([\w ]+)<\/em>/) ?? [];
        const [, used, all] = drawn.match(/Used <strong>R([\d ,]+)<\/strong>.*Budget <strong>R([\d ,]+)</) ?? [];
        if (!used) continue;
        const [left, gone, whole] = [number, used, all].map(text => Number(text.replace(/\D/g, '')));
        assert.equal(word === 'over' ? gone - left : left + gone, whole, `${pay.start}: ${number} ${word}, ${used} of ${all}`);
        seen++;
    }
    assert.ok(seen >= 2);
});
