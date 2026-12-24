// Everything you can do in the app. Each function answers with a list of changes:
//
//     {doc: '2026-06', id: 't1', value: {...}}     value null removes the record
//
// It does not save anything itself. Because a change is just a piece of data, undo is the
// same list backwards (see reversed), and it works for everything.

import {addDays, daysBetween, monthOf} from './dates.js';
import {detectPaydays, existingSpelling, isMonth, lastSalary, nextOrder, makeBook} from './book.js';
import {categorise, normalise, same, UNSORTED} from './rules.js';
import {activeIn, covers, isPlannedFor, kindOf, makesWay, membersOf, plannedLater, sameMembers, thisTime, withAmountFrom, withEarlierStart, withPaydayMoved, withThisTime} from './plan.js';
import {savingAhead} from './engine.js';
import {sum} from './money.js';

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

const savePaydays = dates => ({doc: 'settings', id: 'paydays', value: {dates: [...new Set(dates)].sort()}});

/** What you planned for a payday follows it to its new day, or goes when the payday goes. */
const takeAlong = (book, moves) => [['budget', book.budgets], ['income', book.incomes], ['saving', [book.saving]]].flatMap(([type, records]) =>
    records.filter(record => moves.some(([was]) => isPlannedFor(record, was))).flatMap(record => {
        const after = moves.reduce((value, [was, date]) => withPaydayMoved(value, was, date), record);
        return record.only && !after.only ? removeRecord(type, record) : saveRecord(book, type, after);
    }));

/** Adds a payday to your list, or moves one if you say which one it was. */
export const savePayday = (book, date, was = null) =>
    [savePaydays([...book.paydays.filter(other => other !== was), date]), ...(was ? takeAlong(book, [[was, date]]) : [])];

export const removePayday = (book, date) => [savePaydays(book.paydays.filter(other => other !== date)), ...takeAlong(book, [[date, null]])];

/**
 * "I was paid" on this day. Usually that is a payday on your list, and nothing has to change.
 * If you were paid a few days early, that payday moves, so you don't get two in a row.
 */
export function wasPaid(book, date) {
    const isNear = (other, before, after) => daysBetween(other, date) >= -before && daysBetween(other, date) <= after;
    if (book.paydays.some(other => isNear(other, 0, CLOSE_BY))) return []; // on the day, or typed in later
    const early = book.paydays.filter(other => isNear(other, CLOSE_BY, 0));
    return [savePaydays([...book.paydays.filter(other => !early.includes(other)), date]), ...takeAlong(book, early.map(other => [other, date]))];
}

/** What your salary goes under, so that the app can recognise the next one. */
export const salaryCategory = book => lastSalary(book)?.category ?? 'Income';

/** "That was not my salary": don't ask about this payment again. */
export const notPay = (book, id) => [{doc: 'settings', id: 'notPay', value: {...book.notPay, [id]: true}}];

// ---------- Starting without a statement ----------

/** "This is on my account now." Say it again whenever the app and your account don't agree. */
export const saveStart = (book, amount) => [{doc: 'settings', id: 'start',
    value: {amount, date: book.today, order: nextOrder(book.rows), since: book.start?.since ?? book.today}}];

/** What you get every payday, until the app has seen a real one. */
export const saveSalary = amount => [{doc: 'income', id: 'salary', value: {category: 'Salary', amount, order: 0}}];

/**
 * Your first statement also knows the paydays from before you began. The app only looks for them
 * itself as long as your own list has none that has been.
 */
export function earlierPaydays(docs, book, changes) {
    const first = book.paydays.find(date => date <= book.today);
    if (book.hasStatement || !first) return [];
    const found = detectPaydays(makeBook(applied(docs, changes), book.today)).filter(date => date < addDays(first, -20));
    return found.length ? [savePaydays([...found, ...book.paydays])] : [];
}

// ---------- The plan: budgets, bills, income and savings ----------

const DOCS = {budget: 'budgets', income: 'income'};
const plain = value => Object.fromEntries(Object.entries(value).filter(([, part]) => part !== undefined));

/** Saves one record of the plan, see plan.js. What you put away is kept with the goal. */
export function saveRecord(book, type, {id, last, ...value}) {
    if (type !== 'saving') return [{doc: DOCS[type], id, value: plain(value)}];
    const {category, amount, ...rest} = value;
    const {name, target, before, from} = book.goal;
    return [{doc: 'settings', id: 'goal', value: plain({...rest, name, target, before, from, monthly: amount})}];
}
const removeRecord = (type, {id}) => [{doc: DOCS[type], id, value: null}];

/**
 * A new budget, bill or income, or another one of the same name.
 * @param filledIn {id, type, category, shared, kind, amount, dueDay, ignoreUnder, only}. due is
 *        for a bill: if that one time had another amount, that is over now. shared are the
 *        categories that use it too. Without that list it stays the way it was
 * @param pay from which payday on. Earlier ones stay as they were
 */
export function saveBudget(book, filledIn, pay = book.pay) {
    const type = filledIn.type ?? 'budget';
    const records = type === 'income' ? book.incomes : book.budgets;
    const category = type === 'income' ? filledIn.category.trim() : existingSpelling(book, filledIn.category);
    // One budget per category, so saving an existing category changes that one.
    const twin = activeIn(records, pay).find(b => same(b.category, category) && b.id !== filledIn.id && Boolean(b.only) === Boolean(filledIn.only));
    const old = twin ?? records.find(b => b.id === filledIn.id);
    const shared = filledIn.kind === 'bill' ? [] : (filledIn.shared ?? old?.shared ?? []).map(name => existingSpelling(book, name)).filter(name => !same(name, category));
    const about = {
        category, shared: shared.length ? shared : undefined, fixed: filledIn.kind === 'bill',
        dueDay: filledIn.kind === 'bill' ? filledIn.dueDay : null,
        ignoreUnder: filledIn.kind === 'everyday' ? filledIn.ignoreUnder ?? null : null,
    };
    const fresh = {
        amount: filledIn.amount, perDay: filledIn.kind === 'daily' ? filledIn.amount : null, startsOn: null, starts: [], once: {}, later: {}, skipped: [],
        begins: old ? old.begins ?? null : filledIn.only ? null : pay.start, ends: null, only: filledIn.only ? old?.only ?? pay.start : null,
        order: old?.order ?? nextOrder(records),
    };
    // You planned the same one for later: then it starts now, and stays one.
    const ahead = !old && !filledIn.only ? plannedLater(records, category, pay) : null;
    if (ahead && kindOf(ahead) === filledIn.kind && sameMembers(ahead, about)) return saveRecord(book, type, {...withEarlierStart(ahead, pay, filledIn.amount), ...about});
    // R500 per payday means something else per day, so another kind starts from scratch.
    const {from, skip} = old ? thisTime(old, pay, filledIn.due) : {};
    const record = old && kindOf(old) === filledIn.kind ? withAmountFrom({...withThisTime(old, pay, filledIn.due ?? null, {from, skip}), ...about, only: fresh.only}, pay, filledIn.amount) : {...fresh, ...about};
    const id = old?.id ?? newId('g');
    const regrouped = type === 'budget' && old && !sameMembers(old, record);
    const makeWay = type === 'budget' && (!old || regrouped || (old.only && !record.only)) ? makesWay(book.budgets, {...record, id}, pay).flatMap(other => endRecord(book, type, other, pay)) : [];
    // Who shared it before stays as it was: so that one ends here, and another one goes on.
    if (regrouped && !old.only && startOf(book, old) < pay.start) {
        const from = entries => Object.fromEntries(Object.entries(entries ?? {}).filter(([date]) => date > pay.start));
        const next = {...record, id: newId('g'), begins: pay.start, amount: filledIn.amount, perDay: record.perDay ? filledIn.amount : null, later: from(record.later), once: from(record.once), order: nextOrder(records)};
        return [...makeWay, ...endRecord(book, type, old, pay), ...saveRecord(book, type, next)];
    }
    const changes = [...makeWay, ...saveRecord(book, type, {...record, id})];
    if (twin && filledIn.id) changes.push(...removeRecord(type, {id: filledIn.id})); // renamed onto another
    return changes;
}

/** Something else just this time. Nothing at all means: back to usual. */
export const saveThisTime = (book, {type, record, pay, due}, different = {}) => saveRecord(book, type, withThisTime(record, pay, due, different));

/** Another amount from this payday on. If this one time was different, that is over too. */
export const saveFromNowOn = (book, {type, record, pay, due}, amount) =>
    saveRecord(book, type, withAmountFrom(withThisTime(record, pay, due, {}), pay, amount));

const startOf = (book, record) => record.begins ?? book.pays[0].start;

/** It counts up to this payday. If it never counted before that, it is really gone. */
const endRecord = (book, type, record, pay) => !record.only && startOf(book, record) < pay.start ? saveRecord(book, type, {...record, ends: pay.start}) : removeRecord(type, record);

/** Stops with it from this payday on. */
export function stopFrom(book, type, record, pay) {
    if (record.only) return removeRecord(type, record);
    // Whatever has this name, or one that was planned for later would bring it back.
    const all = (type === 'income' ? book.incomes : book.budgets).filter(other => !other.only && same(other.category, record.category) && sameMembers(other, record) && !(other.ends <= pay.start));
    return all.flatMap(other => endRecord(book, type, other, pay));
}

/** "From 24 May" is off again: the amount, the start or the end that was planned for it. */
export function undoFrom(book, type, record, pay) {
    if (record.begins === pay.start) {
        // The budgets that made way for this one, or that it went on with, go on themselves.
        const back = type !== 'budget' ? [] : book.budgets.filter(other => other.ends === pay.start && !sameMembers(other, record) && membersOf(other).some(name => covers(record, name)));
        return [...removeRecord(type, record), ...back.flatMap(other => saveRecord(book, type, {...other, ends: null}))];
    }
    const {[pay.start]: _, ...later} = record.later ?? {};
    return saveRecord(book, type, {...record, later, ends: record.ends === pay.start ? null : record.ends});
}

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
export function saveGoal(book, {name, target, monthly, saved}) {
    const same = monthly === book.goal.usually; // otherwise what you planned for later is off
    const {id, category, amount, ...planned} = same ? book.saving : {...book.saving, later: {}};
    return [{doc: 'settings', id: 'goal', value: plain({...planned, name, target, monthly: same ? amount : monthly, from: book.goal.from, before: saved - book.goal.moved})}];
}

/**
 * Another amount for all paydays that are the same. Paydays you planned one by one keep theirs:
 * then it is for the ones after that.
 */
export function saveSteady(book, amount) {
    const {coming, saving} = book;
    const last = coming.at(-1);
    const apart = savingAhead(book).steps.length > 0;
    const pay = apart ? last : coming[0] ?? book.pay;
    const later = Object.fromEntries(Object.entries(saving.later ?? {}).filter(([date]) => date <= pay.start));
    const record = withAmountFrom({...saving, later}, pay, amount);
    if (!apart) return saveRecord(book, 'saving', record);
    const {amount: own, skip} = thisTime(saving, last);
    return saveRecord(book, 'saving', withThisTime(record, last, null, {skip, once: skip || own === amount ? null : own}));
}

/** What went to this category from this day on. */
const paidSince = (book, category, date) => sum(book.rows.filter(row => row.date >= date && same(row.category, category)), row => -row.amount);

/** What is saved of your card. The rest is worked out from it, see card.js. */
const cardRecord = ({limit, before, from, rate, category, statementDay, dueDay, last}) =>
    ({doc: 'settings', id: 'card', value: {limit, before, from, rate, category, ...(statementDay && {statementDay, dueDay, last: last ?? null})}});

/**
 * Your credit card. What you say you owe is how it is now, so what you already paid today is in
 * it. If you only change something else, it goes on counting from the day you said it.
 * @param statement {made, due, least} of the last one. least is null if you did not fill it in
 */
export function saveCard(book, {limit, owed, rate, category: name, statement = null}) {
    const {card} = book, category = existingSpelling(book, name);
    const {before, from} = card && card.owed === owed && same(card.category, category) ? card : {before: owed + paidSince(book, category, book.today), from: book.today};
    // The bank does this a few days early when it is closed, and that does not change the usual day.
    const usual = (date, old) => { const day = Number(date.slice(8)); return old >= day && old - day < 5 ? old : day; };
    return [cardRecord({limit, before, from, rate, category, ...(statement && {
        statementDay: usual(statement.made, card?.statementDay), dueDay: usual(statement.due, card?.dueDay), last: statement.least === null ? null : statement})})];
}
export const removeCard = () => [{doc: 'settings', id: 'card', value: null}];

/**
 * A repayment on the very day you said what you owe was in that number already, unless you typed it
 * in after that. So one that is new to us in the file from FNB must not be taken off again.
 */
export function cardAfterImport(docs, book, changes) {
    if (!book.card) return [];
    const {before, from, ownRate, category} = book.card;
    const after = makeBook(applied(docs, changes), book.today);
    const onThatDay = one => paidSince(one, category, from) - paidSince(one, category, addDays(from, 1));
    const inIt = Math.min(onThatDay(after) - onThatDay(book), after.card.paid - book.card.paid);
    return inIt > 0 ? [cardRecord({...book.card, before: before + inIt, rate: ownRate})] : [];
}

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
            (isMonth(name) || ['rules', 'budgets', 'income', 'settings'].includes(name)) && typeof records === 'object'
            && (!isMonth(name) || Object.values(records).every(row => row.date.startsWith(name) && Number.isInteger(row.amount))));
        return good ? docs : null;
    } catch {
        return null;
    }
}
