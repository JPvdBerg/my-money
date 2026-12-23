// What happens when you send a form or press a button. Each handler checks what you filled in
// and answers with {changes, message}, or with {mistake} if something is not right.

import * as change from './changes.js';
import {openFile, planImport, FileProblem, readCsv} from './bank.js';
import {addDays, day, isRealDate, monthLong, shortDay} from './dates.js';
import {rand, readAmount} from './money.js';
import {containsKeyword, normalise, same, SAVINGS, UNSORTED} from './rules.js';
import {earliestEntry} from './drawers.js';
import {afterEntry} from './voice.js';
import {makeBook} from './book.js';

const mistake = text => ({mistake: text});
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

    budget({book}, form) {
        const kind = form.get('kind');
        const amount = readAmount(form.get('amount'));
        const ignoreUnder = form.get('ignoreUnder').trim() ? readAmount(form.get('ignoreUnder')) : null;
        const once = form.get('once')?.trim() ? readAmount(form.get('once')) : null;
        const dueDay = form.get('dueDay') ? Number(form.get('dueDay')) : null;
        const category = form.get('category').trim();
        if (!category || same(category, UNSORTED) || !amount) return mistake('Choose a category and an amount above zero.');
        if (same(category, SAVINGS)) return mistake('Saving has its own page: Goal.');
        if (form.get('ignoreUnder').trim() && ignoreUnder === null) return mistake('"Ignore under" must be an amount, or empty.');
        if (form.get('once')?.trim() && !once) return mistake('The amount for this time must be above zero, or empty.');
        if (dueDay !== null && !(Number.isInteger(dueDay) && dueDay >= 1 && dueDay <= 31)) return mistake('The day must be between 1 and 31.');
        return {changes: change.saveBudget(book, {id: form.get('id'), category, kind, amount, dueDay, ignoreUnder: ignoreUnder || null, once, startsOn: form.get('startsOn') || null}),
            message: `Budget saved for ${category}.`};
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
        const goal = {name: form.get('name').trim() || 'My goal', target: read('target'), monthly: read('monthly'), saved: read('saved')};
        if (Object.values(goal).includes(null)) return mistake('Those amounts are not all numbers, such as 5000.');
        return {changes: change.saveGoal(book, goal), message: 'Goal saved.'};
    },

    'what-if'({book}, form) {
        return {changes: change.saveGoal(book, {...book.goal, monthly: Number(form.get('monthly')) * 100}), message: 'That is your plan now.'};
    },

    rule({docs, book}, form) {
        if (!form.get('keyword').trim() || !form.get('category').trim()) return mistake('Fill in both the words and the category.');
        const changes = change.saveRule(book, {keyword: form.get('keyword'), category: form.get('category')});
        return {changes, message: `Rule saved. ${plural(change.countMoved(docs, book, changes), 'payment')} moved.`};
    },

    async import({book}, form) {
        const file = form.get('file');
        try {
            const plan = planImport(book, readCsv(await openFile(file.name, await file.arrayBuffer())));
            const words = [plan.fresh.length ? plural(plan.fresh.length, 'payment') + ' added.' : 'Nothing new from the bank.'];
            if (plan.known) words.push(`${plan.known} ${plan.known === 1 ? 'was' : 'were'} already here.`);
            if (plan.replaced.length) words.push(`${plan.replaced.length} you typed in made way for the bank's.`);
            if (plan.waiting) words.push(`${plan.waiting} you typed in ${plan.waiting === 1 ? 'is' : 'are'} not at the bank yet, so kept.`);
            return {changes: change.saveImport(plan), page: 'home', message: words.join(' ')};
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
    'skip-budget': ({book}, {id, month, skip}) => {
        const budget = book.budgets.find(b => b.id === id);
        return {changes: change.skipBudget(budget, month, Boolean(skip)), message: `${budget.category} ${skip ? 'is left out of' : 'counts again in'} ${monthLong(month)}.`};
    },
    'remove-budget': ({book}, {id}) =>
        ({changes: change.removeBudget(id), message: `Budget for ${book.budgets.find(b => b.id === id).category} deleted. Your payments stay.`}),
    'remove-payday': ({book}, {date}) => ({changes: change.removePayday(book, date), stay: true, message: `${shortDay(date)} is no longer a payday.`}),
    'paid-early': ({book}, {date}) => ({changes: change.wasPaid(book, date), message: 'Everything starts over from ' + shortDay(date) + '.'}),
    'not-pay': ({book}, {id}) => ({changes: change.notPay(book, id), message: 'All right, nothing changes.'}),
    'remove-rule': ({docs, book}, {id}) => {
        const changes = change.removeRule(id);
        return {changes, message: `Rule deleted. ${plural(change.countMoved(docs, book, changes), 'payment')} moved.`};
    },
    'left-out': ({book}, {category}) => {
        const leaveOut = !book.leftOut.some(name => same(name, category));
        return {changes: change.setLeftOut(book, category, leaveOut), message: category + (leaveOut ? ' is left out of the totals.' : ' counts in the totals again.')};
    },
};

