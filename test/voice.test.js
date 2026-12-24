// What the app says: only what is true, and plain when it is bad news.
import test from 'node:test';
import assert from 'node:assert/strict';
import {makeBook} from '../js/book.js';
import {forecast, noSpendDays} from '../js/engine.js';
import {applied} from '../js/changes.js';
import {readEntry} from '../js/forms.js';
import {afterEntry, remark} from '../js/voice.js';
import {bill, daily, everyday, example, fromBank, PAID, row} from './made-up.js';

const says = ({book}) => remark(book, forecast(book));
const on = (date, more = {}) => example(more, date);
const adding = ({docs, book, today}, how, fields) => {
    const form = new FormData();
    Object.entries({kind: 'out', when: today, text: '', newCategory: '', incomeText: '', ...fields}).forEach(([name, value]) => form.set(name, value));
    const {changes, row: added} = readEntry(book, form);
    return afterEntry(book, makeBook(applied(docs, changes), today), added, how);
};

test('the line at the top of Home', () => {
    assert.equal(says(on('2030-05-24')), 'A fresh start.');
    assert.equal(says(on('2030-06-04')), 'Wifi goes off tomorrow.');
    assert.equal(says(on('2030-06-05')), 'Wifi goes off today.');
    assert.equal(says(on('2030-06-24', {rows: fromBank(1000, PAID, ['2030-06-23', 'PURCH CORNER SPAR 400000******0000', -90])})), 'One more sleep to payday.');
    assert.equal(says(on('2030-06-15')), 'Your statement is 14 days old.');
    assert.equal(says(on('2030-06-02')), '', 'you bought something yesterday');
});

test('days without spending: only when it really knows', () => {
    const rows = fromBank(1000, PAID, ['2030-05-25', 'FLAT RENT', -8000], ['2030-05-28', 'PURCH CORNER SPAR 400000******0000', -250], ['2030-06-02', 'WIFI', -700]);
    const more = {rows, rules: [['FLAT RENT', 'Rent'], ['WIFI', 'Wifi']], budgets: [bill('Rent', 8000), bill('Wifi', 700, 2)]};
    assert.equal(says(on('2030-06-03', more)), '5 days in a row without spending.');
    assert.notEqual(says(on('2030-06-04', more)), '6 days in a row without spending.', 'nothing is known about 3 June');
});

test('an everyday payment gets two words, a bill gets its name', () => {
    const calm = on('2030-06-03', {budgets: [bill('Wifi', 700, 5), bill('Phone', 300, 9)]});
    assert.equal(adding(calm, 'new', {amount: '24.99', text: 'Chocolate', category: 'Food'}).text, 'Got it. Chocolate, R24.99.');
    assert.equal(adding(calm, 'bill', {amount: '700', text: 'Wifi', category: 'Wifi', due: '2030-06-05'}).text, 'Wifi is paid.');
    const last = adding(on('2030-06-03'), 'bill', {amount: '700', text: 'Wifi', category: 'Wifi', due: '2030-06-05'});
    assert.deepEqual(last, {text: 'Wifi is paid. That was the last one before payday.', big: true});
    assert.equal(adding(on('2030-06-03'), 'bill', {amount: '400', text: 'Wifi', category: 'Wifi', due: '2030-06-05'}).text, 'Wifi, R400. R300 is still open.');
});

test('too much: plain, without "got it"', () => {
    const {text, big} = adding(on('2030-06-03', {budgets: [everyday('Fuel', 1500), daily('Groceries', 100)]}), 'new', {amount: '1600', text: 'Petrol', category: 'Fuel'});
    assert.match(text, /^Petrol, R1,600\. Fuel is over by R100\.$/);
    assert.ok(!big);
});

test('short for the bills: that comes before any good news', () => {
    const {book, ...rest} = on('2030-06-03'); // R12,750 at the bank, R700 still to go off
    assert.equal(adding({book, ...rest}, 'new', {amount: '12500', text: 'Trip', category: 'Fun'}).text, 'Trip, R12,500. You are now R450 short for the bills before payday.');
    assert.match(adding({book, ...rest}, 'new', {kind: 'move', from: 'bank', to: 'saving', amount: '12500'}).text, /You are now R450 short/);
});

test('spending or saving money that a budget needs is no good news either', () => {
    const now = on('2030-06-03'); // R12,050 after the bills, and R4,450 of that is for groceries and fuel
    for (const fields of [{amount: '11000', text: 'Trip', category: 'Fun'}, {kind: 'move', from: 'bank', to: 'saving', amount: '11000'}]) {
        assert.match(adding(now, 'new', fields).text, /, R11,000\. You are now R3,400 short for fuel and groceries\.$/);
    }
});

test('a bill and an old statement go before a holiday or a fresh start', () => {
    const rows = fromBank(1000, ['2030-12-20', 'ACME SALARY', 20000]);
    const more = {rows, budgets: [bill('Wifi', 700, 25)], paydays: ['2030-12-20', '2031-01-24']};
    assert.equal(says(on('2030-12-25', more)), 'Wifi goes off today.');
    assert.equal(says(on('2030-12-25', {...more, budgets: []})), 'Christmas Day. Money can wait.');
    assert.equal(says(on('2031-01-24', more)), 'Your statement is 35 days old.');
});

test('one payment you typed says nothing about the days before it', () => {
    const rows = [...fromBank(1000, PAID), row('2030-06-02', 'Salad', -50)];
    assert.equal(noSpendDays(on('2030-06-04', {rows}).book).length, 1, 'only 24 May, the day the statement ends');
});

test('the goal: every quarter once, and the end', () => {
    const save = amount => adding(on('2030-06-03', {budgets: []}), 'new', {kind: 'move', from: 'bank', to: 'saving', amount}); // R500 of R10,000 is there
    assert.equal(save('500').text, 'R500 closer to Bicycle.');
    assert.equal(save('2000').text, 'A quarter of the way to Bicycle.');
    assert.equal(save('5000').text, 'Halfway to Bicycle.');
    assert.deepEqual(save('9500'), {text: 'You made it. Bicycle is yours.', big: true});
});

test('payday', () => {
    const {text, big} = adding(on('2030-06-25'), 'payday', {kind: 'in', source: 'payday', amount: '20000'});
    assert.equal(text, 'Payday! A fresh start, until Thu 25 Jul.');
    assert.ok(big);
});
