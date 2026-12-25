// What you spent next to last time, on the same day after payday.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {nextToLast} from '../js/engine.js';
import {compare, spending} from '../js/pages.js';
import {forecast} from '../js/engine.js';
import {bill, everyday, example, fromBank, PAID, R, row} from './made-up.js';

const LAST = ['2030-04-25', 'ACME SALARY', 20000];
const THEN = [LAST, ['2030-04-26', 'FLAT RENT', -8000], ['2030-04-27', 'SPAR', -300], ['2030-05-03', 'TOY', -90], ['2030-05-04', 'SPAR', -1000], ['2030-05-10', 'TOY', -500]];
const NOW = [PAID, ['2030-05-24', 'SPAR', -200], ['2030-05-30', 'FLAT RENT', -8100], ['2030-06-01', 'ENGEN', -250], ['2030-06-02', 'AUNT', -400]];
const at = (today, {rows = fromBank(1000, ...THEN, ...NOW), ...more} = {}) => {
    const {docs, book} = example({rows, rules: [['FLAT RENT', 'Rent'], ['SPAR', 'Groceries'], ['TOY', 'Toys'], ['ENGEN', 'Fuel'], ['AUNT', 'Aunt']], budgets: [bill('Rent', 8000, 28), everyday('Fuel', 1500)],
        leftOut: ['Aunt'], paydays: ['2030-04-25', '2030-05-24', '2030-06-25'], ...more}, today);
    return {docs, book, now: forecast(book), params: {}, back: {href: '#/spending', title: 'Spending'}, view: 0, store: {name: null}};
};

test('the same number of days of both, without bills and without what does not count', () => {
    const {book} = at('2030-06-03'), {days, is, was, categories, list, before} = nextToLast(book);
    assert.equal(before.start, '2030-04-25');
    assert.equal(days, 10); // 24 May to 2 June: nobody knows about the 3rd yet
    assert.deepEqual([is, was], [R(450), R(1390)]); // the first 10 days last time were up to 4 May, with that day
    assert.deepEqual(categories.map(one => [one.category, one.is, one.was]), [['Groceries', R(200), R(1300)], ['Fuel', R(250), 0], ['Toys', 0, R(90)]]);
    assert.equal(list.length, 29);
    assert.deepEqual([list[0].soFar, list[9].soFar, list[10].soFar, list[2].plan, list[9].plan, list[28].plan], [R(200), R(450), null, R(300), R(1390), R(1890)]);
});

test('the pages say it, and the parts come to the whole', () => {
    const c = at('2030-06-03');
    assert.match(String(spending(c)), /#\/compare[^]*Next to last time[^]*R940[^]*less/);
    assert.match(String(compare(c)), /R940<[^]*less<[^]*R450[^]*10 days[^]*R1,390[^]*Groceries[^]*R1,300 last time[^]*R200/);
    const more = at('2030-06-03', {rows: [...fromBank(1000, ...THEN, ...NOW), row('2030-06-03', 'Bike', -5000, {chosen: 'Toys'})]});
    assert.match(String(compare(more)), /R4,060<[^]*more</);
    assert.doesNotMatch(String(compare(more)), /class="over|is-over/); // red is for too much, and more is not always that
});

test('it keeps quiet as long as it would not be fair', () => {
    const none = (today, more) => { const c = at(today, more); assert.equal(nextToLast(c.book), null, today); assert.doesNotMatch(String(spending(c)), /Next to last time/); assert.match(String(compare(c)), /Nothing to compare/); };
    none('2030-06-03', {rows: fromBank(1000, ...THEN.slice(2), ...NOW)}); // the statement starts somewhere in the middle of last time
    none('2030-06-03', {rows: fromBank(1000, ...NOW), paydays: ['2030-05-24', '2030-06-25']}); // there is no last time
    none('2030-06-03', {rows: fromBank(1000, LAST, ['2030-04-26', 'FLAT RENT', -8000], ...NOW)}); // nothing but a bill
    none('2030-05-26', {rows: fromBank(1000, ...THEN, ...NOW.slice(0, 2))}); // too early to say anything
    none('2030-06-25'); // payday, and your salary is not in yet
    // Last time was over after 20 days, so there is no 25th day to compare with.
    none('2030-06-20', {rows: [...fromBank(1000, ...THEN, ...NOW), row('2030-06-18', 'Pie', -20, {chosen: 'Food'})], paydays: ['2030-04-25', '2030-05-10', '2030-05-24', '2030-06-25']});
});
