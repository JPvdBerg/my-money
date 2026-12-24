// What happens when you send a form or press a button. Each handler checks what you filled in
// and answers with {changes, message}, or with {mistake} if something is not right.

import * as change from './changes.js';
import {openFile, planImport, FileProblem, readCsv} from './bank.js';
import {addDays, day, isRealDate, shortDay} from './dates.js';
import {rand, readAmount, whole} from './money.js';
import {containsKeyword, normalise, same, SAVINGS, UNSORTED} from './rules.js';
import {earliestEntry} from './drawers.js';
import {afterEntry} from './voice.js';
import {isIn, makeBook} from './book.js';
import {countsOn, recordsOf, timesOf} from './engine.js';
import {budgetsFor, covers, isShared, kindOf, nameOf, plannedLater, sameMembers} from './plan.js';
import {hasMinimum} from './card.js';

const mistake = text => ({mistake: text});
const findTime = (book, type, id, key) => timesOf(book, type, recordsOf(book, type).find(record => record.id === id)).find(time => time.key === key);
/** "until 24 May", "on 30 April" or "from 24 May to 20 June", to use in a sentence. */
const timeIn = ({due, label}) => due ? 'on ' + label : label.startsWith('until') ? label : 'from ' + label;
const plural = (count, word) => count + ' ' + word + (count === 1 ? '' : 's');

/** Reads the add form. Returns {changes, row, payday}, or a mistake. */
export function readEntry(book, form) {
    const amount = readAmount(form.get('amount'));
    if (!amount) return mistake('Type an amount above zero, such as 24.99.');
    const kind = form.get('kind');
    const date = form.get('when') === 'other' ? form.get('date') : form.get('when') ?? book.today;
    const earliest = earliestEntry(book);
    if (!isRealDate(date) || date > book.today) return mistake('That day still has to come. Add it once it happens.');
    if (earliest && date < earliest) return mistake(`Your statement already covers ${day(date, book.today)}, so that is counted.`);

    const id = form.get('id');
    const signed = kind === 'in' ? amount : -amount;
    if (!id && book.rows.some(row => !row.typed && row.date === date && row.amount === signed)) {
        return mistake(`Your statement already has ${rand(amount)} on ${day(date, book.today)}.`);
    }
    const payday = kind === 'in' && form.get('source') === 'payday';
    const category = kind === 'save' ? SAVINGS : payday ? change.salaryCategory(book)
        : kind === 'in' ? form.get('source') ?? '' : form.get('newCategory').trim() || form.get('category') || '';
    const text = kind === 'save' ? 'To savings' : kind === 'in' ? form.get('incomeText').trim() || (payday ? 'Salary' : same(category, SAVINGS) ? 'From savings' : '') : form.get('text');
    const changes = [...change.saveEntry(book, {id, date, text, category, amount: signed, due: form.get('due') || null}), ...(payday && !id ? change.wasPaid(book, date) : [])];
    const saved = changes.find(c => c.value && 'amount' in c.value);
    return {changes, payday, row: {...saved.value, id: saved.id, category: saved.value.chosen ?? UNSORTED}};
}

export const FORMS = {
    entry({docs, book}, form) {
        const result = readEntry(book, form);
        if (result.mistake) return result;
        const {row, changes, payday} = result;
        const after = makeBook(change.applied(docs, changes), book.today);
        const newPay = payday && !form.get('id');
        const how = form.get('id') ? 'changed' : newPay ? 'payday' : form.has('due') ? 'bill' : 'new';
        const {text, big} = afterEntry(book, after, row, how);
        return {changes, fresh: row.id, message: text, big, newPay, page: newPay ? 'home' : null};
    },

    categorise({docs, book}, form) {
        const row = book.rows.find(other => other.id === form.get('id'));
        const category = form.get('newCategory').trim() || form.get('category') || '';
        const scope = form.get('scope');
        const margin = Number(form.get('margin'));
        if (!category || same(category, UNSORTED)) return mistake('Choose a category, or type a new one.');
        if (scope === 'one') return {changes: change.setCategory(book, row, category), message: `This payment is now ${category}.`};
        if (!containsKeyword(normalise(row.text), normalise(form.get('keyword')))) {
            return mistake("The words must come from this payment's description, from the start of a word.");
        }
        if (!(margin >= 0 && margin <= 50)) return mistake('The margin must be between 0 and 50 percent.');
        const changes = change.saveRuleFrom(docs, book, row, {keyword: form.get('keyword'), category, margin: scope === 'any' ? null : margin});
        return {changes, message: `${plural(change.countMoved(docs, book, changes), 'payment')} moved to ${category}. New ones will follow.`};
    },

    /** The first screen, and later only the amount: what is on your account now. */
    start({book}, form) {
        const text = form.get('amount').trim(), size = readAmount(text.replace(/^-/, ''));
        if (size === null) return mistake('Type what is on your account now, such as 5000.');
        const amount = text.startsWith('-') ? -size : size; // overdrawn
        if (!form.has('payday')) return {changes: change.saveStart(book, amount), message: `You have ${rand(amount)}.`};
        const payday = form.get('payday');
        if (!isRealDate(payday) || payday <= book.today || payday > addDays(book.today, 100)) return mistake('Choose the day you are paid next.');
        const salary = form.get('salary').trim() ? readAmount(form.get('salary')) : 0;
        if (salary === null) return mistake('What you get paid is not a number, such as 20000.');
        return {changes: [...change.saveStart(book, amount), ...change.savePayday(book, payday), ...(salary ? change.saveSalary(salary) : [])], page: 'home', message: 'Ready. Add what you spend with the +.'};
    },

    /** From a payday on: a budget, a bill, an income, or what you put away. */
    budget({book}, form) {
        const type = form.get('type');
        const pay = [book.pay, ...book.coming].find(other => other.start === form.get('pay'));
        const amount = readAmount(form.get('amount'));
        const since = pay === book.pay ? '' : ', from ' + shortDay(pay.start);
        if (type === 'saving') {
            if (amount === null) return mistake('Type an amount, or 0 to put nothing away.');
            return {plan: {pay, category: SAVINGS}, changes: change.saveFromNowOn(book, {type, record: book.saving, pay, due: null}, amount), message: `Savings: ${whole(amount)} every payday${since}.`};
        }
        const kind = form.get('kind') ?? 'everyday';
        const category = form.get('category').trim();
        const ignoreUnder = form.get('ignoreUnder')?.trim() ? readAmount(form.get('ignoreUnder')) : null;
        const dueDay = form.get('dueDay') ? Number(form.get('dueDay')) : null;
        if (!category || same(category, UNSORTED) || !amount) return mistake('Fill in a name and an amount above zero.');
        if (type === 'budget' && same(category, SAVINGS)) return mistake('What you save has its own row in the plan.');
        if (form.get('ignoreUnder')?.trim() && ignoreUnder === null) return mistake('"Don\'t count" must be an amount, or empty.');
        if (dueDay !== null && !(Number.isInteger(dueDay) && dueDay >= 1 && dueDay <= 31)) return mistake('The day must be between 1 and 31.');
        const shared = kind === 'bill' ? [] : form.get('sharing') ? form.getAll('shared').filter(name => !same(name, category)) : undefined;
        const wanted = {category, shared: shared ?? book.budgets.find(other => other.id === form.get('id'))?.shared};
        if (type === 'budget') {
            const others = budgetsFor(book, pay).filter(other => other.id !== form.get('id'));
            const pool = others.find(other => isShared(other) && covers(other, category));
            if (pool) return mistake(`${category} already shares a budget: ${nameOf(pool)}. Change that one.`);
            const busy = (wanted.shared ?? []).find(name => others.some(other => covers(other, name) && (other.fixed || isShared(other))));
            if (busy) return mistake(`${busy} is a bill, or shares another budget. It can't share this one.`);
        }
        const name = type === 'budget' ? nameOf(wanted) : category;
        const filledIn = {type, shared, id: form.get('id'), category, kind, amount, dueDay, ignoreUnder: ignoreUnder || null, only: form.get('only') === 'yes', due: form.get('due') || null};
        const ahead = type === 'budget' && !filledIn.id && !filledIn.only && plannedLater(book.budgets, category, pay);
        const goesOn = ahead && kindOf(ahead) === kind && sameMembers(ahead, wanted);
        const plan = {pay, category, id: form.get('id') || (goesOn && ahead.id)};
        if (goesOn) return {plan, changes: change.saveBudget(book, filledIn, pay), message: `${name}: ${whole(amount)}${kind === 'daily' ? ' a day' : ''}. You planned it from ${shortDay(ahead.begins)}, now it starts ${pay === book.pay ? 'right away' : 'on ' + shortDay(pay.start)}.`};
        return {plan, changes: change.saveBudget(book, filledIn, pay), message: `${name}: ${whole(amount)}${kind === 'daily' ? ' a day' : ''}${filledIn.only ? ', just this time' : since}.`};
    },

    /** Something else just this time. */
    once({book}, form) {
        const time = findTime(book, form.get('type'), form.get('id'), form.get('key'));
        const {record, pay} = time;
        const category = nameOf(record);
        const plan = {pay, category: record.category, id: record.id};
        const asked = time.type === 'budget' && hasMinimum(book, record, pay);
        if (form.get('use') === 'no') return {plan, changes: change.saveThisTime(book, time, {skip: true}), message: `${asked ? 'Only the minimum of your card,' : category + ' is left out'} ${timeIn(time)}.`};
        const typed = readAmount(form.get('amount'));
        if (!typed) return mistake(`Type an amount above zero, or choose ${asked ? 'Only the minimum' : 'Leave it out'}.`);
        const from = form.get('from') || null;
        if (from && !(isRealDate(from) && isIn(pay, from))) return mistake(`Choose a day from ${shortDay(pay.start)} up to ${shortDay(addDays(pay.end, -1))}.`);
        const once = typed === countsOn(book, time) ? null : typed; // nothing to remember
        const later = from && from > pay.start ? from : null;
        const words = [once && `${whole(typed)}${record.perDay ? ' a day' : ''}`, later && 'from ' + shortDay(later)].filter(Boolean).join(', ');
        return {plan, changes: change.saveThisTime(book, time, {once, from: later}), message: words ? `${category}: ${words}, ${timeIn(time)}.` : `${category} is as usual ${timeIn(time)}.`};
    },

    payday({book}, form) {
        const date = form.get('date');
        const was = form.get('was');
        if (!isRealDate(date) || date > addDays(book.today, 400)) return mistake('Choose a date within a year from now.');
        if (book.paydays.includes(date) && date !== was) return mistake('That one is already on your list.');
        return {changes: change.savePayday(book, date, was), stay: true, message: was ? `Payday moved to ${day(date, book.today)}.` : `Payday added: ${day(date, book.today)}.`};
    },

    goal({book}, form) {
        const read = name => form.get(name).trim() ? readAmount(form.get(name)) : 0;
        const goal = {name: form.get('name').trim() || 'My goal', target: read('target'), monthly: form.has('monthly') ? read('monthly') : book.goal.usually, saved: read('saved')};
        if (Object.values(goal).includes(null)) return mistake('Those amounts are not all numbers, such as 5000.');
        return {changes: change.saveGoal(book, goal), message: 'Goal saved.'};
    },

    card({book}, form) {
        const owed = readAmount(form.get('owed').replace('-', '')); // FNB writes what you owe as R-1,234
        const limit = readAmount(form.get('limit'));
        if (owed === null || !limit) return mistake('Fill in what you owe and your limit, such as 12000.');
        const typed = form.get('rate').replace(',', '.').replace('%', '').trim(), rate = typed ? Number(typed) : null;
        if (typed && !(rate >= 0 && rate <= 100)) return mistake('The interest is a number, such as 21.25.');
        const category = form.get('category').trim() || 'Credit card';
        if ([SAVINGS, UNSORTED].some(name => same(name, category))) return mistake('Choose another category for your repayments.');
        const [made, due] = [form.get('made') || null, form.get('due') || null], least = form.get('least')?.trim() ? readAmount(form.get('least')) : null;
        if (!made !== !due || (least !== null && !made)) return mistake('Fill in both days that are on your statement, or none.');
        if (made && !(isRealDate(made) && isRealDate(due) && made <= book.today && due > made && due < addDays(made, 45))) return mistake('Those days can\u2019t be right. The minimum is due a few weeks after the statement.');
        if (form.get('least')?.trim() && least === null) return mistake('The minimum is an amount, such as 450.');
        return {changes: change.saveCard(book, {limit, owed, rate, category, statement: made && {made, due, least}}), page: 'card', message: 'Your card is saved.'};
    },

    'what-if'({book}, form) {
        return {changes: change.saveSteady(book, Number(form.get('monthly')) * 100), message: 'That is your plan now.'};
    },

    rule({docs, book}, form) {
        if (!form.get('keyword').trim() || !form.get('category').trim()) return mistake('Fill in both the words and the category.');
        const changes = change.saveRule(book, {keyword: form.get('keyword'), category: form.get('category')});
        return {changes, message: `Rule saved. ${plural(change.countMoved(docs, book, changes), 'payment')} moved.`};
    },

    async import({docs, book}, form) {
        const file = form.get('file');
        try {
            const plan = planImport(book, readCsv(await openFile(file.name, await file.arrayBuffer())));
            const words = [plan.fresh.length ? plural(plan.fresh.length, 'payment') + ' added.' : 'Nothing new from the bank.'];
            if (plan.known) words.push(`${plan.known} ${plan.known === 1 ? 'was' : 'were'} already here.`);
            if (plan.replaced.length) words.push(`${plan.replaced.length} you typed in made way for the bank's.`);
            if (plan.waiting) words.push(`${plan.waiting} you typed in ${plan.waiting === 1 ? 'is' : 'are'} not at the bank yet, so kept.`);
            const changes = change.saveImport(plan);
            return {changes: [...changes, ...change.earlierPaydays(docs, book, changes), ...change.cardAfterImport(docs, book, changes)], page: 'home', message: words.join(' ')};
        } catch (error) {
            if (error instanceof FileProblem) return mistake(error.message + ' Nothing was imported.');
            console.error(error);
            return mistake('That file could not be read. Nothing was imported.');
        }
    },

    async backup({docs}, form) {
        const backup = change.readBackup(await form.get('file').text());
        return backup ? {changes: change.restore(docs, backup), page: 'home', message: 'Your data is back.'}
            : mistake('That is not a backup from this app. Nothing has changed.');
    },
};

/** The buttons with data-do. data: the other data- attributes of the button. */
export const BUTTONS = {
    'remove-entry': ({book}, {id}) => {
        const row = book.rows.find(other => other.id === id);
        return {changes: change.removeRow(row), message: row.text + ' removed.'};
    },
    'let-rules-decide': ({book}, {id}) =>
        ({changes: change.setCategory(book, book.rows.find(row => row.id === id), ''), message: 'Your rules decide again.'}),
    'as-usual': ({book}, {type, id, key}) => {
        const time = findTime(book, type, id, key);
        return {changes: change.saveThisTime(book, time), message: `${nameOf(time.record)} is as usual ${timeIn(time)}.`};
    },
    'stop': ({book}, {type, id, pay: start}) => {
        const record = recordsOf(book, type).find(other => other.id === id);
        const pay = [book.pay, ...book.coming].find(other => other.start === start);
        return {changes: change.stopFrom(book, type, record, pay), message: pay === book.pay ? `${nameOf(record)} is gone from your plan. Your payments stay.` : `${nameOf(record)} stops from ${shortDay(start)}.`};
    },
    'undo-from': ({book}, {type, id, pay: start}) => {
        const record = recordsOf(book, type).find(other => other.id === id);
        return {changes: change.undoFrom(book, type, record, {start}), message: `${nameOf(record)} does not change on ${shortDay(start)}.`};
    },
    'remove-payday': ({book}, {date}) => ({changes: change.removePayday(book, date), stay: true, message: `${shortDay(date)} is no longer a payday.`}),
    'paid-early': ({book}, {date}) => ({changes: change.wasPaid(book, date), message: 'Everything starts over from ' + shortDay(date) + '.'}),
    'not-pay': ({book}, {id}) => ({changes: change.notPay(book, id), message: 'All right, nothing changes.'}),
    'remove-card': () => ({changes: change.removeCard(), page: 'home', message: 'Your card is gone from the app. Your payments stay.'}),
    'erase': ({docs}) => ({changes: change.restore(docs, {}), page: 'home', message: 'Everything is deleted.'}),
    'remove-rule': ({docs, book}, {id}) => {
        const changes = change.removeRule(id);
        return {changes, message: `Rule deleted. ${plural(change.countMoved(docs, book, changes), 'payment')} moved.`};
    },
    'left-out': ({book}, {category}) => {
        const leaveOut = !book.leftOut.some(name => same(name, category));
        return {changes: change.setLeftOut(book, category, leaveOut), message: category + (leaveOut ? ' is left out of the totals.' : ' counts in the totals again.')};
    },
};

