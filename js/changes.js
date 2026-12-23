// Everything you can do in the app. Each function answers with a list of changes:
//
//     {doc: '2026-06', id: 't1', value: {...}}     value null removes the record
//
// It does not save anything itself. Because a change is just a piece of data, undo is the
// same list backwards (see reversed), and it works for everything.

import {daysBetween, monthOf} from './dates.js';
import {existingSpelling, isIn, isMonth, lastSalary, nextOrder, makeBook} from './book.js';
import {categorise, normalise, same, UNSORTED} from './rules.js';

const CLOSE_BY = 10; // days

const newId = letter => letter + crypto.randomUUID().replaceAll('-', '').slice(0, 16);

/** The documents after these changes. The ones you pass in stay as they are. */
export function applied(docs, changes) {
    const result = {...docs};
    for (const {doc, id, value} of changes) {
        result[doc] = {...result[doc]};
        if (value === null) delete result[doc][id];
        else result[doc][id] = value;
    }
    return result;
}

/** The changes that put everything back the way it was. */
export function reversed(docs, changes) {
    const seen = new Set();
    return changes.filter(({doc, id}) => !seen.has(doc + '/' + id) && seen.add(doc + '/' + id))
        .map(({doc, id}) => ({doc, id, value: docs[doc]?.[id] ?? null}));
}

// ---------- Payments you type in ----------

const rowRecord = row => ({
    date: row.date, text: row.text, amount: row.amount, balance: row.balance ?? null,
    chosen: row.chosen ?? null, due: row.due ?? null, order: row.order,
});
const rowChange = row => ({doc: monthOf(row.date), id: row.id, value: rowRecord(row)});

/**
 * Adds a payment, or changes the one with this id.
 * @param entry {id, date, text, amount, category, due}. Below zero is money out.
 */
export function saveEntry(book, entry) {
    const old = entry.id ? book.rows.find(row => row.id === entry.id) : null;
    const category = entry.category.trim() ? existingSpelling(book, entry.category) : suggestCategory(book, entry.text, entry.amount > 0);
    const row = {
        id: old?.id ?? newId('t'), order: old?.order ?? nextOrder(book.rows), balance: null,
        date: entry.date, amount: entry.amount, chosen: category || null, due: entry.due ?? old?.due ?? null,
        text: entry.text.trim() || category || 'Payment',
    };
    const moved = old && monthOf(old.date) !== monthOf(row.date);
    return [...(moved ? [{doc: monthOf(old.date), id: old.id, value: null}] : []), rowChange(row)];
}

export const removeRow = row => [{doc: monthOf(row.date), id: row.id, value: null}];

/** What you chose the last time you typed this, or what your rules say. Empty if neither knows. */
export function suggestCategory(book, text, moneyIn) {
    const wanted = normalise(text);
    if (!wanted) return '';
    const earlier = book.rows.find(row => row.typed && row.category !== UNSORTED && normalise(row.text) === wanted);
    const category = earlier?.category ?? categorise(text, moneyIn ? 100 : -100, book.rules);
    return category === UNSORTED ? '' : category;
}

// ---------- Paydays ----------

const savePaydays = dates => [{doc: 'settings', id: 'paydays', value: {dates: [...new Set(dates)].sort()}}];

/** Adds a payday to your list, or moves one if you say which one it was. */
export const savePayday = (book, date, was = null) => savePaydays([...book.paydays.filter(other => other !== was), date]);

export const removePayday = (book, date) => savePaydays(book.paydays.filter(other => other !== date));

/**
 * "I was paid" on this day. Usually that is a payday on your list, and nothing has to change.
 * If you were paid a few days early, that payday moves, so you don't get two in a row.
 */
export function wasPaid(book, date) {
    const isNear = (other, before, after) => daysBetween(other, date) >= -before && daysBetween(other, date) <= after;
    if (book.paydays.some(other => isNear(other, 0, CLOSE_BY))) return []; // on the day, or typed in later
    return savePaydays([...book.paydays.filter(other => !isNear(other, CLOSE_BY, 0)), date]);
}

/** What your salary goes under, so that the app can recognise the next one. */
export const salaryCategory = book => lastSalary(book)?.category ?? 'Income';

/** "That was not my salary": don't ask about this payment again. */
export const notPay = (book, id) => [{doc: 'settings', id: 'notPay', value: {...book.notPay, [id]: true}}];

// ---------- Budgets ----------

const budgetRecord = ({id, ...budget}) => budget;

export function saveBudget(book, filledIn) {
    const category = existingSpelling(book, filledIn.category);
    // One budget per category, so saving an existing category changes that one.
    const twin = book.budgets.find(b => same(b.category, category) && b.id !== filledIn.id);
    const old = twin ?? book.budgets.find(b => b.id === filledIn.id);
    const value = {
        category, fixed: filledIn.kind === 'bill', amount: filledIn.amount,
        dueDay: filledIn.kind === 'bill' ? filledIn.dueDay : null,
        perDay: filledIn.kind === 'daily' ? filledIn.amount : null,
        startsOn: filledIn.kind === 'daily' ? filledIn.startsOn : null,
        ignoreUnder: filledIn.kind === 'everyday' ? filledIn.ignoreUnder : null,
        once: filledIn.kind === 'everyday' ? onceFor(book, old, filledIn.once) : {},
        skipped: old?.skipped ?? [], order: old?.order ?? nextOrder(book.budgets),
    };
    const changes = [{doc: 'budgets', id: old?.id ?? newId('g'), value}];
    if (twin && filledIn.id) changes.push({doc: 'budgets', id: filledIn.id, value: null}); // renamed onto another
    return changes;
}

/** Another amount for this stretch only. What you had in earlier ones stays as it was. */
const onceFor = (book, old, amount) => ({
    ...Object.fromEntries(Object.entries(old?.once ?? {}).filter(([date]) => !isIn(book.pay, date))),
    ...(amount ? {[book.pay.start]: amount} : {}),
});

/** Leaves a budget out for one month, or counts it again. The budget itself stays. */
export function skipBudget(budget, month, skip) {
    const skipped = (budget.skipped ?? []).filter(other => other !== month);
    return [{doc: 'budgets', id: budget.id, value: {...budgetRecord(budget), skipped: skip ? [...skipped, month] : skipped}}];
}

export const removeBudget = id => [{doc: 'budgets', id, value: null}];

// ---------- Categories and rules ----------

/** Puts one payment in a category. An empty one lets your rules decide again. */
export const setCategory = (book, row, category) =>
    [rowChange({...row, chosen: category ? existingSpelling(book, category) : null})];

/**
 * Saves a rule. One with the same words and the same amount is replaced. A different amount
 * makes a second rule, so one name can have several categories.
 */
export function saveRule(book, {keyword, category, amount = null, margin = null}) {
    const words = normalise(keyword);
    const old = book.rules.find(rule => rule.keyword === words && rule.amount === amount);
    return [{doc: 'rules', id: old?.id ?? newId('r'), value: {
        keyword: words, category: existingSpelling(book, category), amount, margin, order: old?.order ?? nextOrder(book.rules)}}];
}

export const removeRule = id => [{doc: 'rules', id, value: null}];

/** A rule made from a payment you tapped. Payments like it move along, now and in future. */
export function saveRuleFrom(docs, book, row, {keyword, category, margin}) {
    const rule = saveRule(book, {keyword, category, amount: margin === null ? null : row.amount, margin});
    const changes = [...rule, ...setCategory(book, row, '')]; // the rule decides for this one too
    const after = makeBook(applied(docs, changes), book.today).rows.find(other => other.id === row.id);
    // If an even more specific rule won, still do what you asked for this payment.
    return same(after.category, category) ? changes : [...rule, ...setCategory(book, row, category)];
}

/** How many payments have another category after these changes. */
export function countMoved(docs, book, changes) {
    const before = new Map(book.rows.map(row => [row.id, row.category]));
    return makeBook(applied(docs, changes), book.today).rows.filter(row => before.get(row.id) !== row.category).length;
}

export function setLeftOut(book, category, leaveOut) {
    const names = book.leftOut.filter(name => !same(name, category));
    return [{doc: 'settings', id: 'leftOut', value: {names: leaveOut ? [...names, category] : names}}];
}

// ---------- The goal, and files ----------

/** You fill in what is saved in total. What your payments already explain is taken off. */
export const saveGoal = (book, {name, target, monthly, saved}) =>
    [{doc: 'settings', id: 'goal', value: {name, target, monthly, from: book.goal.from, before: saved - book.goal.moved}}];

export const saveImport = plan => [...plan.replaced.flatMap(removeRow), ...plan.fresh.map(rowChange)];

/** Puts a backup back: everything there is now goes, everything in the backup comes. */
export function restore(docs, backup) {
    const changes = [];
    for (const [doc, records] of Object.entries(docs)) {
        for (const id of Object.keys(records)) if (!backup[doc]?.[id]) changes.push({doc, id, value: null});
    }
    for (const [doc, records] of Object.entries(backup)) {
        for (const [id, value] of Object.entries(records)) changes.push({doc, id, value});
    }
    return changes;
}

/** Checks that a file is one of our backups. Returns its documents, or null. */
export function readBackup(text) {
    try {
        const {app, docs} = JSON.parse(text);
        const good = app === 'my-money' && Object.entries(docs).every(([name, records]) =>
            (isMonth(name) || ['rules', 'budgets', 'settings'].includes(name)) && typeof records === 'object'
            && (!isMonth(name) || Object.values(records).every(row => row.date.startsWith(name) && Number.isInteger(row.amount))));
        return good ? docs : null;
    } catch {
        return null;
    }
}
