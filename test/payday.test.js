// Rolling over from payday to payday, and what you type in making way for the bank's version.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {isWaitingForPay, makeBook, possiblePay} from '../js/book.js';
import {bankId, FileProblem, openFile, planImport, readCsv} from '../js/bank.js';
import {applied, readBackup, removePayday, restore, reversed, saveImport, savePayday, savePot, wasPaid} from '../js/changes.js';
import {billsIn, budgetsIn, forecast} from '../js/engine.js';
import {readEntry} from '../js/forms.js';
import {example, fromBank, PAID, R, row} from './made-up.js';

const form = values => ({get: name => ({newCategory: '', incomeText: '', text: '', when: null, ...values})[name] ?? null});
const typedRows = book => book.rows.filter(r => r.typed);

// ---------- Paydays ----------

test('on a known payday everything starts over by itself', () => {
    const {docs} = example();
    const before = makeBook(docs, '2030-06-24');
    const after = makeBook(docs, '2030-06-25');
    assert.deepEqual([before.pay.start, before.pay.end], ['2030-05-24', '2030-06-25']);
    assert.deepEqual([after.pay.start, after.pay.end, after.pay.known], ['2030-06-25', '2030-07-25', true]);
    assert.ok(budgetsIn(after, after.pay).everyday.every(line => line.spent === 0));
    assert.equal(billsIn(after, after.pay).find(b => b.budget.category === 'Rent').paid, false);
    assert.equal(isWaitingForPay(after), true); // the salary is not in yet
});

test('without a next payday it counts on a month, and says so', () => {
    const {book} = example({paydays: ['2030-05-24']});
    assert.deepEqual(book.pay, {start: '2030-05-24', end: '2030-06-24', known: false});
});

test('without any payday the biggest amount in is taken', () => {
    assert.equal(example({paydays: ['2030-06-25']}).book.pay.start, '2030-05-24');
});

test('add, move and remove paydays', () => {
    const {docs, today, book} = example();
    const list = changes => makeBook(applied(docs, changes), today).paydays;
    assert.ok(list(savePayday(book, '2030-08-23')).includes('2030-08-23'));
    assert.deepEqual(list(savePayday(book, '2030-06-21', '2030-06-25')), ['2030-05-24', '2030-06-21', '2030-07-25']);
    assert.deepEqual(list(removePayday(book, '2030-07-25')), ['2030-05-24', '2030-06-25']);
});

test('"Payday" on the day itself: the list stays, the money is there', () => {
    const {docs} = example();
    const book = makeBook(docs, '2030-06-25');
    const result = readEntry(book, form({kind: 'in', source: 'payday', amount: '20000'}));
    assert.equal(result.changes.length, 1);
    const after = makeBook(applied(docs, result.changes), book.today);
    assert.equal(isWaitingForPay(after), false);
    assert.equal(after.pay.start, '2030-06-25');
    assert.equal(forecast(after).balance + forecast(after).added, R(32750));
});

test('a refund on payday is not your salary', () => {
    const {docs} = example({rows: fromBank(1000, PAID, ['2030-06-25', 'SHOP REFUND', 50])});
    const book = makeBook(docs, '2030-06-25'), salary = book.incomes.find(income => income.id === 'salary');
    assert.equal(isWaitingForPay(book), true);
    assert.equal(salary.amount, R(20000)); // and not R50 in every month to come

    // Much less than usual, but typed in as your salary: then it is.
    const small = readEntry(book, form({kind: 'in', source: 'payday', amount: '7000'}));
    const after = makeBook(applied(docs, small.changes), book.today);
    assert.equal(isWaitingForPay(after), false);
    assert.equal(after.incomes.find(income => income.id === 'salary').amount, R(7000));
});

test('paid a few days early: that payday moves, you do not get two', () => {
    const {docs} = example();
    const book = makeBook(docs, '2030-06-21');
    const after = makeBook(applied(docs, wasPaid(book, '2030-06-21')), book.today);
    assert.deepEqual(after.paydays, ['2030-05-24', '2030-06-21', '2030-07-25']);
    assert.deepEqual([after.pay.start, after.pay.end], ['2030-06-21', '2030-07-25']);
});

test('a salary-sized amount halfway asks if you were paid early', () => {
    const rows = [...fromBank(1000, PAID), row('2030-06-20', 'Salary', 19000)];
    assert.equal(possiblePay(example({rows}, '2030-06-21').book).amount, R(19000));
    assert.equal(possiblePay(example().book), null);
});

// ---------- Typed in, and then the file from the bank ----------

const importing = (docs, today, ...payments) => {
    const book = makeBook(docs, today);
    const plan = planImport(book, payments);
    return {plan, book: makeBook(applied(docs, saveImport(plan)), today)};
};

test('what you typed makes way for the same payment from the bank, with your category', () => {
    const {docs, today} = example();
    docs['2030-06'].t9 = row('2030-06-02', 'Chocolate', -24.99, {chosen: 'Treats', order: 9});
    const {plan, book} = importing(docs, today, ...fromBank(12750, ['2030-06-03', 'PURCH KIOSK 400000******0000', -24.99]));
    assert.equal(plan.replaced.length, 1);
    assert.equal(typedRows(book).length, 0);
    assert.equal(book.rows[0].category, 'Treats');
    assert.equal(forecast(book).afterBills, R(12750 - 24.99 - 700));
});

test('a rounded amount matches too, and what the bank does not have yet stays', () => {
    const {docs, today} = example();
    docs['2030-06'].t8 = row('2030-06-02', 'Lunch', -150, {chosen: 'Food', order: 8});
    docs['2030-06'].t9 = row('2030-06-03', 'Taxi', -80, {chosen: 'Transport', order: 9});
    const {plan, book} = importing(docs, today, ...fromBank(12750, ['2030-06-03', 'PURCH DINER 400000******0000', -152.4]));
    assert.equal(plan.replaced.length, 1);
    assert.equal(plan.waiting, 1);
    assert.deepEqual(typedRows(book).map(r => r.text), ['Taxi']);
});

test('older than the statement: it goes, because the statement is complete', () => {
    const {docs} = example();
    docs['2030-06'].t9 = row('2030-06-02', 'Cash at the market', -60, {order: 9});
    const {book} = importing(docs, '2030-06-12', ...fromBank(12750, ['2030-06-02', 'PURCH KIOSK', -10], ['2030-06-10', 'MWEB', -700]));
    assert.equal(typedRows(book).length, 0);
});

test('a bill you ticked is taken over, also when the bank shows it in two parts', () => {
    const {docs} = example({rows: fromBank(1000, PAID)});
    const today = '2030-05-25';
    const start = makeBook(docs, today);
    const rent = billsIn(start, start.pay).find(b => b.budget.category === 'Rent');
    const paid = readEntry(start, form({kind: 'out', amount: '8000', text: 'Rent', category: 'Rent', due: rent.due}));
    const ticked = applied(docs, paid.changes);
    assert.equal(forecast(makeBook(ticked, today)).billsTotal, R(700));
    const {book} = importing(ticked, today, ...fromBank(21000, ['2030-05-25', 'FLAT RENT', -7500], ['2030-05-25', 'FLAT RENT', -500]));
    assert.equal(typedRows(book).length, 0);
    assert.equal(billsIn(book, book.pay).find(b => b.budget.category === 'Rent').paid, true);
});

test('the same file twice adds nothing, two equal buys on one day are two', () => {
    const {docs, today} = example();
    const file = fromBank(12750, ['2030-06-03', 'PURCH KIOSK', -10], ['2030-06-03', 'PURCH KIOSK', -10]);
    const {plan, book} = importing(docs, today, ...file);
    assert.equal(plan.fresh.length, 2);
    assert.notEqual(bankId(file[0]), bankId(file[1]));
    assert.equal(planImport(book, file).fresh.length, 0);
});

test('a salary you typed is replaced by the real one', () => {
    const {docs} = example();
    docs['2030-06'].t9 = row('2030-06-25', 'Salary', 20000, {chosen: 'Income', order: 9});
    const {book} = importing(docs, '2030-06-26', ...fromBank(12750, ['2030-06-25', 'ACME SALARY', 20000]));
    assert.equal(typedRows(book).length, 0);
    assert.equal(isWaitingForPay(book), false);
});

// ---------- The form ----------

test('the form stops mistakes', () => {
    const {book} = example();
    const mistake = values => readEntry(book, form({kind: 'out', category: 'Food', amount: '10', ...values})).mistake;
    assert.match(mistake({amount: '0'}), /above zero/);
    assert.match(mistake({when: 'other', date: '2030-06-04'}), /still has to come/);
    assert.match(mistake({when: 'other', date: '2030-05-20'}), /already covers/);
    assert.match(mistake({when: 'other', date: '2030-06-01', amount: '250'}), /already has/);
    assert.equal(mistake({}), undefined);
});

test('saved: it goes to the goal', () => {
    const {docs, today, book} = example();
    const {changes} = readEntry(book, form({kind: 'move', from: 'bank', to: 'saving', amount: '250'}));
    assert.equal(makeBook(applied(docs, changes), today).pots[0].saved, R(750));
});

test('filling in the savings total yourself wins, and it follows your payments from there', () => {
    const {docs, today} = example();
    docs['2030-06'].t9 = row('2030-06-03', 'To savings', -400, {chosen: 'Savings', order: 9});
    const book = makeBook(docs, today);
    const after = applied(docs, savePot(book, {...book.pots[0], saved: R(5000), rate: 0}));
    assert.equal(makeBook(after, today).pots[0].saved, R(5000));
});

// ---------- Undo and backups ----------

test('undo puts everything back exactly', () => {
    const {docs, today, book} = example();
    const plan = planImport(book, fromBank(12750, ['2030-06-03', 'PURCH KIOSK', -10]));
    for (const changes of [saveImport(plan), savePayday(book, '2030-08-23'), restore(docs, {rules: {}})]) {
        const back = applied(applied(docs, changes), reversed(docs, changes));
        const {counts, called, paidAfter} = book; // two functions are never equal
        assert.deepEqual({...makeBook(back, today), counts, called, paidAfter}, book);
    }
});

test('a backup comes back the way it was, other files are refused', () => {
    const {docs} = example();
    const backup = readBackup(JSON.stringify({app: 'my-money', docs}));
    const back = applied({'2029-01': {x: {}}}, restore({'2029-01': {x: {}}}, backup));
    assert.deepEqual(back, {...docs, '2029-01': {}});
    assert.equal(readBackup('{"app":"other","docs":{}}'), null);
    assert.equal(readBackup('not even json'), null);
});

// ---------- The file ----------

const CSV = 'Account,123\n\nDate,Amount,Balance,Description\n2030/06/01,-24.99,"1,000.01",PURCH KIOSK, CORNER\n2030/06/02,50.00,1050.01,"REFUND ""OK"""\n';

test('reads the CSV from FNB', () => {
    assert.deepEqual(readCsv(CSV), [
        {date: '2030-06-01', text: 'PURCH KIOSK, CORNER', amount: -2499, balance: 100001},
        {date: '2030-06-02', text: 'REFUND "OK"', amount: 5000, balance: 105001}]);
});

test('says what is wrong instead of guessing', () => {
    assert.throws(() => readCsv('hello'), FileProblem);
    assert.throws(() => readCsv(CSV.replace('-24.99', '"24,99"')), /not an amount/);
    assert.throws(() => readCsv(CSV.replace('2030/06/01', '2030/02/30')), /not a date/);
});

test('reads a zip', async () => {
    const zip = await zipped('history.csv', CSV);
    assert.equal(await openFile('history.ZIP', zip), CSV);
    await assert.rejects(openFile('x.zip', new ArrayBuffer(40)), FileProblem);
});

/** The smallest possible zip with one file in it. */
async function zipped(name, text) {
    const packed = Buffer.from(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt16LE(name.length, 28);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(1, 10);
    end.writeUInt32LE(30 + name.length + packed.length, 16);
    const all = Buffer.concat([local, Buffer.from(name), packed, central, Buffer.from(name), end]);
    return all.buffer.slice(all.byteOffset, all.byteOffset + all.length);
}
