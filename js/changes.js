// Everything you can do in the app. Each function answers with a list of changes:
//
//     {doc: '2026-06', id: 't1', value: {...}}     value null removes the record
//
// It does not save anything itself. Because a change is just a piece of data, undo is the
// same list backwards (see reversed), and it works for everything.

import {addDays, daysBetween, monthOf} from './dates.js';
import {calendarOf, detectPaydays, existingSpelling, GUESS_FROM, isMonth, lastSalary, nextOrder, makeBook} from './book.js';
import {categorise, normalise, same, SAVINGS, UNSORTED} from './rules.js';
import {activeIn, covers, isPlannedFor, kindOf, makesWay, membersOf, plannedLater, sameMembers, startsOf, thisTime, usualOn, withAmountFrom, withEarlierStart, withPaydayMoved, withThisTime} from './plan.js';
import {changeIn, findPot, FIRST, isRateOn, putInSince, savedAs, savingAhead, taxYearOf} from './savings.js';
import {CARD} from './card.js';
import {sum} from './money.js';

const CLOSE_BY = 10; // days
const SAME_ONE = 15; // days: a payday this close to where one was, is that one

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

/**
 * What is saved of a payment. Most have none of the last five:
 *
 *     account  'card', or the savings it was paid from or came in on. Without it: your current account
 *     pot      which savings, for money you moved to or from them. If a rule decides, that says it
 *     outOf    the savings that this money came from, if you paid it over your current account
 *     plan     the planned purchase that it was
 *     split    what of it was for other categories: a list of {category, amount}. The rest is for its own
 */
const rowRecord = ({date, text, amount, balance, chosen, due, order, account, pot, outOf, plan, split}) => ({
    date, text, amount, balance: balance ?? null, chosen: chosen ?? null, due: due ?? null, order,
    ...(account && {account}), ...(pot && same(chosen, SAVINGS) && {pot}), ...(outOf && {outOf}), ...(plan && {plan}),
    ...(split?.length && chosen && amount < 0 && !same(chosen, SAVINGS) && {split: split.map(({category, amount}) => ({category, amount}))}),
});
function rowChange(row) {
    if (row.whole) throw new Error('This is only a part of a payment.'); // or the bank's amount would be gone
    return {doc: monthOf(row.date), id: row.id, value: rowRecord(row)};
}

/**
 * Adds a payment, or changes the one with this id.
 * @param entry {id, date, text, amount, category, due, account, pot, plan, split}. Below zero is money out.
 */
export function saveEntry(book, entry) {
    const old = entry.id ? book.rows.find(row => row.id === entry.id) : null;
    const category = entry.category.trim() ? existingSpelling(book, entry.category) : suggestCategory(book, entry.text, entry.amount > 0);
    const row = {
        id: old?.id ?? newId('t'), order: old?.order ?? nextOrder(book.rows), balance: null,
        date: entry.date, amount: entry.amount, chosen: category || null, due: entry.due ?? old?.due ?? null,
        text: entry.text.trim() || category || 'Payment',
        account: entry.account, pot: entry.pot, plan: entry.plan ?? old?.plan, outOf: !entry.account && entry.amount < 0 ? old?.outOf : null,
        split: besides(book, entry.split, category),
    };
    const moved = old && monthOf(old.date) !== monthOf(row.date);
    return [...(moved ? [{doc: monthOf(old.date), id: old.id, value: null}] : []), rowChange(row)];
}

/** The parts of a payment that are not for this category. */
const besides = (book, split, category) => (split ?? []).filter(part => !same(book.called(part.category), category));

/**
 * Says that a part of a payment was for another category. The rest stays where it is.
 * @param was the category of that part until now, or nothing if it is a new part
 * @param part {category, amount}, or null to put it back with the rest
 */
export function savePart(book, row, was, part) {
    const own = part && {category: existingSpelling(book, part.category), amount: part.amount}, is = one => was && same(book.called(one.category), was);
    const split = (row.split ?? []).flatMap(one => is(one) ? own ?? [] : one);
    return [rowChange({...row, chosen: row.category, split: was || !own ? split : [...split, own]})];
}

export const removeRow = row => [{doc: monthOf(row.date), id: row.id, value: null}];

/** What you chose the last time you typed this, or what your rules say. Empty if neither knows. */
export function suggestCategory(book, text, moneyIn) {
    const wanted = normalise(text);
    if (!wanted) return '';
    const earlier = book.rows.find(row => row.typed && row.category !== UNSORTED && normalise(row.text) === wanted);
    const category = earlier?.category ?? book.called(categorise(text, moneyIn ? 100 : -100, book.rules));
    return category === UNSORTED ? '' : category;
}

// ---------- Paydays ----------

const savePaydays = dates => ({doc: 'settings', id: 'paydays', value: {dates: [...new Set(dates)].sort()}});

/** What you planned for a payday follows it to its new day, or goes when the payday goes. */
const takeAlong = (book, moves) => [['budget', book.budgets], ['income', book.incomes], ['saving', book.pots]].flatMap(([type, records]) =>
    records.filter(record => moves.some(([was]) => isPlannedFor(record, was))).flatMap(record => {
        const after = moves.reduce((value, [was, date]) => withPaydayMoved(value, was, date), record);
        return record.only && !after.only ? removeRecord(type, record) : saveRecord(book, type, after);
    }));

/**
 * Another list of paydays. The estimates can change with it, and what you planned goes along with every
 * payday that moves: to the new one closest to it, or if you say so to the one it became.
 * @param moves a list of [was, date]
 */
function setPaydays(book, dates, moves = []) {
    const [before, after] = [book.calendar, calendarOf(book, dates)].map(list => list.map(one => one.date).filter(date => date > addDays(book.pay.start, -1)));
    const free = after.filter(date => !before.includes(date) && !moves.some(([, to]) => to === date));
    const gone = before.filter(date => !after.includes(date) && !moves.some(([was]) => was === date));
    const closest = was => free.filter(date => Math.abs(daysBetween(was, date)) <= SAME_ONE)
        .sort((a, b) => Math.abs(daysBetween(was, a)) - Math.abs(daysBetween(was, b)))[0] ?? null;
    return [savePaydays(dates), ...takeAlong(book, [...moves, ...gone.map(was => [was, closest(was)])])];
}

/** Adds a payday to your list, or moves one if you say which one it was. That can be an estimate too. */
export const savePayday = (book, date, was = null) => setPaydays(book, [...book.paydays.filter(other => other !== was), date], was && was !== date ? [[was, date]] : []);

/** You are not sure of this one any more. Usually there is an estimate in its place, and your plan is for that one then. */
export const removePayday = (book, date) => setPaydays(book, book.paydays.filter(other => other !== date));

/**
 * "I was paid" on this day. Usually that is a payday on your list, and nothing has to change.
 * If you were paid a few days early, that payday moves, so you don't get two in a row. An estimate
 * always makes way for the real day.
 */
export function wasPaid(book, date) {
    const isNear = (other, before, after) => daysBetween(other, date) >= -before && daysBetween(other, date) <= after;
    if (book.paydays.some(other => isNear(other, 0, CLOSE_BY))) return []; // on the day, or typed in later
    const early = book.paydays.filter(other => isNear(other, CLOSE_BY, 0));
    const guess = book.calendar.filter(one => one.guessed && isNear(one.date, CLOSE_BY, CLOSE_BY)).map(one => one.date)
        .sort((a, b) => Math.abs(daysBetween(a, date)) - Math.abs(daysBetween(b, date))).slice(0, early.length ? 0 : 1);
    return setPaydays(book, [...book.paydays.filter(other => !early.includes(other)), date], [...early, ...guess].filter(other => other !== date).map(other => [other, date]));
}

/** The app started over on a likely day, and now the bank shows when your salary really came: then that is your payday. */
export function realPaydays(docs, book, changes) {
    const after = makeBook(applied(docs, changes), book.today), usual = lastSalary(book)?.amount ?? book.incomes.find(income => income.id === 'salary')?.amount;
    const {guessed, start} = after.pay;
    const salary = guessed && usual && after.cash.filter(row => !row.typed && after.counts(row) && row.amount >= usual * GUESS_FROM && !after.notPay[row.id]
        && Math.abs(daysBetween(start, row.date)) <= CLOSE_BY).sort((a, b) => b.amount - a.amount)[0];
    return salary ? wasPaid(after, salary.date) : [];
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
    return found.length ? setPaydays(book, [...found, ...book.paydays]) : [];
}

// ---------- The plan: budgets, bills, income and savings ----------

const DOCS = {budget: 'budgets', income: 'income'};
const plain = value => Object.fromEntries(Object.entries(value).filter(([, part]) => part !== undefined));

/** Saves one record of the plan, see plan.js. What you put away is kept with the savings it is for. */
export function saveRecord(book, type, {id, last, ...value}) {
    return type === 'saving' ? [{doc: 'settings', id: savedAs(id), value: potRecord(value)}] : [{doc: DOCS[type], id, value: plain(value)}];
}
const removeRecord = (type, {id}) => [{doc: DOCS[type], id, value: null}];

/**
 * A new budget, bill or income, or another one of the same name.
 * @param filledIn {id, type, category, shared, inside, kind, amount, dueDay, ignoreUnder, only}. due
 *        is for a bill: if that one time had another amount, that is over now. shared are the
 *        categories that use it too, and inside says that they are only a part of it. Without
 *        those two it stays the way it was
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
        category, ...withShared(shared, filledIn.inside ?? old?.inside, old?.limits), fixed: filledIn.kind === 'bill',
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

/** What a budget remembers of the categories that use it too. A limit goes when its category does. */
function withShared(shared, inside, limits = []) {
    const kept = limits.filter(limit => limit.amount && shared.some(name => same(name, limit.category)));
    return {shared: shared.length ? shared : undefined, inside: (shared.length && inside) || undefined, limits: kept.length ? kept : undefined};
}

/**
 * Puts something inside a budget: hair products in your groceries. It uses the same money, so nothing else changes.
 * @param most how much of it can go to that, or null if that does not matter
 */
export function putInside(book, budget, category, most = null) {
    const name = existingSpelling(book, category), {shared = [], limits = [], inside} = budget, isNew = !covers(budget, name);
    return shareWith(book, budget, withShared(isNew ? [...shared, name] : shared, shared.length ? inside : true,
        [...limits.filter(limit => !same(limit.category, name)), {category: name, amount: most}]));
}

/** Takes it out again. What it cost does not use this budget any more. */
export const takeOut = (book, budget, category) => shareWith(book, budget, withShared(budget.shared.filter(name => !same(name, category)), budget.inside, budget.limits));

/** The same budget for other categories, from this payday on. Earlier ones stay as they were, and so does all you planned. */
function shareWith(book, budget, shared) {
    const {pay} = book, next = {...budget, ...shared};
    const makeWay = makesWay(book.budgets, next, pay).flatMap(other => endRecord(book, 'budget', other, pay));
    if (sameMembers(budget, next) || budget.only || startOf(book, budget) >= pay.start) return [...makeWay, ...saveRecord(book, 'budget', next)];
    const isAhead = key => key.length === 7 ? key >= monthOf(pay.start) : key >= pay.start; // some are a month, see thisTime()
    const ahead = entries => Object.fromEntries(Object.entries(entries ?? {}).filter(([key]) => isAhead(key))), amount = usualOn(budget, pay.start);
    return [...makeWay, ...endRecord(book, 'budget', budget, pay), ...saveRecord(book, 'budget', {...next, id: newId('g'), begins: pay.start, amount, perDay: budget.perDay ? amount : null,
        once: ahead(budget.once), later: ahead(budget.later), startsOn: null, starts: startsOf(budget).filter(isAhead), skipped: (budget.skipped ?? []).filter(isAhead)})];
}

/**
 * Makes a bill of something that goes off every month, see regular.js. The payments go under the name of
 * the bill, or the app would never see that it is paid. Those that a rule does not reach are moved one by one.
 */
export function saveRegular(docs, book, {words, rows}, {category, amount, dueDay}) {
    const rule = rows.every(row => same(row.category, category)) ? [] : saveRule(book, {keyword: words, category});
    const after = makeBook(applied(docs, rule), book.today).rows.filter(row => rows.some(other => other.id === row.id));
    return [...rule, ...after.filter(row => !same(row.category, category)).flatMap(row => setCategory(book, row, category)),
        ...saveBudget(book, {category, kind: 'bill', amount, dueDay})];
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

/** Puts one payment in a category. An empty one lets your rules decide again. pot: which savings it was for. */
export const setCategory = (book, row, category, pot = null) =>
    [rowChange({...row, chosen: category ? existingSpelling(book, category) : null, pot, split: besides(book, row.split, category)})];

/**
 * Saves a rule. One with the same words and the same amount is replaced. A different amount
 * makes a second rule, so one name can have several categories.
 */
export function saveRule(book, {keyword, category, amount = null, margin = null, pot = null}) {
    const words = normalise(keyword);
    const old = book.rules.find(rule => rule.keyword === words && rule.amount === amount);
    return [{doc: 'rules', id: old?.id ?? newId('r'), value: {
        keyword: words, category: existingSpelling(book, category), amount, margin, order: old?.order ?? nextOrder(book.rules), ...(pot && {pot})}}];
}

export const removeRule = id => [{doc: 'rules', id, value: null}];

/** A rule made from a payment you tapped. Payments like it move along, now and in future. */
export function saveRuleFrom(docs, book, row, {keyword, category, margin, pot = null}) {
    const rule = saveRule(book, {keyword, category, amount: margin === null ? null : row.amount, margin, pot});
    const changes = [...rule, ...setCategory(book, row, '')]; // the rule decides for this one too
    const after = makeBook(applied(docs, changes), book.today).rows.find(other => other.id === row.id);
    // If an even more specific rule won, still do what you asked for this payment.
    return same(after.category, category) && (!pot || after.pot === pot) ? changes : [...rule, ...setCategory(book, row, category, pot)];
}

/** How many payments are somewhere else after these changes. */
export function countMoved(docs, book, changes) {
    const place = row => row.category + (same(row.category, SAVINGS) ? row.pot : ''), before = new Map(book.rows.map(row => [row.id, place(row)]));
    return makeBook(applied(docs, changes), book.today).rows.filter(row => before.get(row.id) !== place(row)).length;
}

/**
 * Another name for a category, or one that becomes part of another. Nothing is rewritten: the app only
 * remembers that the one is now called the other, so it works for old payments and for shops it knows.
 */
export function renameCategory(book, was, now) {
    const others = book.names.filter(one => !same(one.was, was) && !same(one.was, now));
    return [{doc: 'settings', id: 'names', value: {list: [...others.map(one => same(one.now, was) ? {...one, now} : one), {was, now}]}}];
}

export function setLeftOut(book, category, leaveOut) {
    const names = book.leftOut.filter(name => !same(name, category));
    return [{doc: 'settings', id: 'leftOut', value: {names: leaveOut ? [...names, category] : names}}];
}

/** How you like to read thousands. It goes with your data, so your phone and your computer do the same. */
export const saveThousands = how => [{doc: 'settings', id: 'numbers', value: {thousands: how}}];

// ---------- Your savings ----------

const isEmpty = value => value == null || value === false || value === '' || (typeof value === 'object' && !Object.keys(value).length);

const filled = record => Object.fromEntries(Object.entries(record).filter(([, value]) => !isEmpty(value)));

/** What is saved of one of your savings. What is as usual is left out, and the rest is worked out, see savings.js. */
function potRecord({name, target, before, from, began, amount, once, later, skipped, starts, order, keep, by, asked, closed, since, kind, notice, until, rates, steps, interestDay, putIn, spends = []}) {
    return filled({name, target, before, from, began: began === from ? null : began, monthly: amount, once, later, skipped, starts, order, keep, by, asked, closed, since,
        kind: kind === 'normal' ? null : kind, notice, until, rates, steps: filled(steps), interestDay: interestDay === 1 ? null : interestDay, putIn,
        spends: spends.map(({id, text, amount, note, url, group, date, asked}) => filled({id, text, amount, note, url, group, date, asked}))});
}
const savePlan = (book, pot) => saveRecord(book, 'saving', pot);

/**
 * New savings, or what you changed about them.
 * @param filledIn {id, name, target, saved, keep, by, kind, notice, until, rate, higher, always,
 *        interestDay, putIn}, and for new ones monthly and startsNow. saved is what is in it now.
 *        rate is in % a year and higher its steps, see stepsOn() in savings.js. They count from today,
 *        unless it always was that. putIn is what you put in it this tax year
 */
export function savePot(book, {id, name, target, saved, keep, by, kind = 'normal', notice, until, rate = 0, higher = [], always = false, interestDay = 1, putIn = null, monthly = 0, startsNow = true}) {
    const {today} = book, old = findPot(book, id), next = startsNow ? null : book.coming[0];
    const pot = old ?? {id: book.pots.some(other => other.id === FIRST) ? newId('pot') : FIRST, order: nextOrder(book.pots), began: today, rates: {}, steps: {},
        amount: next ? 0 : monthly, later: next && monthly ? {[next.start]: monthly} : {}};
    // The same balance again changes nothing. Another one counts from today, and what you did today is already in it.
    const {before, from} = old?.saved === saved ? old : {before: saved - sum(book.rows.filter(row => row.date === today), row => changeIn(pot, row)), from: today};
    const about = {kind, notice: kind === 'notice' ? notice : null, until: kind === 'fixed' ? until : null, interestDay};
    // The steps belong to the rate of that day, so they are saved under the same one.
    const isSame = isRateOn({...pot, ...about}, today, {rate, higher}), isAllNew = !old || always, since = isAllNew ? pot.began : today;
    const rates = isSame ? pot.rates : {...(isAllNew ? {} : pot.rates), ...(rate || higher.length || !isAllNew ? {[since]: rate} : {})};
    const steps = isSame ? pot.steps : {...(isAllNew ? {} : pot.steps), [since]: Object.fromEntries(higher.map(one => [one.from, one.rate]))};
    // You set a new goal after you reached the old one. What you bought for that one is not for this one.
    const isNext = old?.target > 0 && old.reached >= old.target && old.target !== target;
    const changed = {...pot, name, target, before, from, keep, by: keep ? null : by, asked: by === old?.by ? old?.asked : null, ...about, rates, steps, ...(isNext && {since: addDays(today, 1)}),
        putIn: kind !== 'tax-free' ? null : putIn === null ? pot.putIn : {year: taxYearOf(today), amount: putIn - (old ? putInSince(book, {...old, putIn: null}, taxYearOf(today)) : 0)}};
    // The first savings can be a guess, from payments that went somewhere. With a second one it has to be real.
    return [...(old ? [] : book.pots.filter(other => other.isGuess).flatMap(other => savePlan(book, other))), ...savePlan(book, changed)];
}

/** Closed savings are out of your totals and your plan. What happened with them stays. */
export const closePot = (book, pot) => savePlan(book, {...pot, closed: book.today});
export const reopenPot = (book, pot) => savePlan(book, {...pot, closed: null});
/** Empty before you close it: what was in it is no longer yours, or is in another one already. */
export const emptyPot = (book, pot) => savePlan(book, {...pot, closed: book.today, from: book.today,
    before: -sum(book.rows.filter(row => row.date === book.today), row => changeIn(pot, row))});
/** Only for savings without any payment. */
export const removePot = ({id}) => [{doc: 'settings', id: savedAs(id), value: null}];

/**
 * Something you will buy from these savings: a new one, or a change of the one with this id. It
 * keeps its place on the list.
 * @param filledIn {text, amount} and, only if you know it, note: more about it, url: the page of
 *        the shop, group: what it belongs with, and date: the day you will buy it
 */
export function saveSpend(book, pot, {id, text, amount, note, url, group, date}) {
    const old = pot.spends.find(item => item.id === id), others = pot.spends.filter(item => item !== old);
    const item = {id: old?.id ?? newId('s'), text, amount, note, url, date, asked: old && old.date === date ? old.asked : null,
        group: others.find(other => other.group && same(other.group, group))?.group ?? group}; // spelled the way you did before
    return savePlan(book, {...pot, spends: old ? pot.spends.map(other => other === old ? item : other) : [...others, item]});
}
export const removeSpend = (book, pot, id) => savePlan(book, {...pot, spends: pot.spends.filter(item => item.id !== id)});

/** You told the bank that you need the money, for one of those or for all of it. */
export const gaveNotice = (book, pot, id, date = book.today) => savePlan(book, id === 'rest' ? {...pot, asked: date}
    : {...pot, spends: pot.spends.map(item => item.id === id ? {...item, asked: date} : item)});

/**
 * Another amount for all paydays that are the same. Paydays you planned one by one keep theirs:
 * then it is for the ones after that.
 */
export function saveSteady(book, pot, amount) {
    const last = savingAhead(book, pot).steps.at(-1)?.pay, apart = Boolean(last);
    const pay = last ?? book.coming[0] ?? book.pay;
    const later = Object.fromEntries(Object.entries(pot.later ?? {}).filter(([date]) => date <= pay.start));
    const record = withAmountFrom({...pot, later}, pay, amount);
    if (!apart) return savePlan(book, record);
    const {amount: own, skip} = thisTime(pot, last);
    return savePlan(book, withThisTime(record, last, null, {skip, once: skip || own === amount ? null : own}));
}

/** The same amount from the next payday on, whatever you planned for those paydays before. */
export function saveEvery(book, pot, amount) {
    const next = book.coming[0] ?? book.pay, isBefore = date => date < next.start;
    const before = entries => Object.fromEntries(Object.entries(entries ?? {}).filter(([date]) => isBefore(date)));
    return savePlan(book, withAmountFrom({...pot, once: before(pot.once), later: before(pot.later), skipped: (pot.skipped ?? []).filter(isBefore)}, next, amount));
}

// ---------- Your credit card, and files ----------

/** What you paid off from this day on, and what you bought with the card. */
const paidSince = (book, category, date) => sum(book.rows.filter(row => row.date >= date && row.account !== CARD && same(row.category, category)), row => -row.amount);
const boughtSince = (book, date) => sum(book.rows.filter(row => row.date >= date && row.account === CARD), row => -row.amount);

/** What is saved of your card. The rest is worked out from it, see card.js. */
const cardRecord = ({limit, before, from, began, rate, category, statementDay, dueDay, last}) =>
    ({doc: 'settings', id: 'card', value: {limit, before, from, ...(began && began !== from && {began}), rate, category, ...(statementDay && {statementDay, dueDay, last: last ?? null})}});

/**
 * Your credit card. What you say you owe is how it is now, so what you already paid or bought today
 * is in it. If you only change something else, it goes on counting from the day you said it.
 * @param statement {made, due, least} of the last one. least is null if you did not fill it in
 * @param bought    true if you owe more because you bought things. Those get a payment of their own,
 *        so that they count as spending too
 */
export function saveCard(book, {limit, owed, rate, category: name, statement = null, bought = false}) {
    const {card} = book, category = existingSpelling(book, name), isSame = card && same(card.category, category);
    const more = bought && isSame && owed > card.owed ? owed - card.owed : 0;
    const {before, from} = isSame && (more || card.owed === owed) ? card : {before: owed + paidSince(book, category, book.today) - boughtSince(book, book.today), from: book.today};
    // The bank does this a few days early when it is closed, and that does not change the usual day.
    const usual = (date, old) => { const day = Number(date.slice(8)); return old >= day && old - day < 5 ? old : day; };
    return [cardRecord({limit, before, from, began: card?.began, rate, category, ...(statement && {
        statementDay: usual(statement.made, card?.statementDay), dueDay: usual(statement.due, card?.dueDay), last: statement.least === null ? null : statement})}),
    ...(more ? [rowChange({id: newId('t'), order: nextOrder(book.rows), date: book.today, text: 'Bought with my card', amount: -more, account: CARD})] : [])];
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

export const saveImport = plan => [...plan.replaced.flatMap(removeRow), ...plan.changed.map(rowChange), ...plan.fresh.map(rowChange)];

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
