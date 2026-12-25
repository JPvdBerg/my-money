// What happens when you send a form or press a button. Each handler checks what you filled in
// and answers with {changes, message}, or with {mistake} if something is not right.

import * as change from './changes.js';
import {openFile, planImport, FileProblem, isOtherAccount, readCsv} from './bank.js';
import {addDays, day, isRealDate, nth, shortDay} from './dates.js';
import {rand, readAmount, sum, whole} from './money.js';
import {containsKeyword, normalise, same, SAVINGS, UNSORTED} from './rules.js';
import {BANK, earliestEntry, sharedIn} from './drawers.js';
import {webPage} from './html.js';
import {afterEntry} from './voice.js';
import {categoryNames, existingSpelling, inParts, isIn, makeBook} from './book.js';
import {startOf} from './paydays.js';
import {countsOn, everydayLine, forecast, recordsOf, timesOf} from './engine.js';
import {budgetsFor, covers, isShared, kindOf, nameOf, plannedLater, sameMembers} from './plan.js';
import {CARD, hasMinimum} from './card.js';
import {changeIn, findPot, FIRST, INTEREST, neededFor, savedAs} from './savings.js';
import {regularIn} from './regular.js';

const mistake = text => ({mistake: text});
const findTime = (book, type, id, key) => timesOf(book, type, recordsOf(book, type).find(record => record.id === id)).find(time => time.key === key);
/** "until 24 May", "on 30 April" or "from 24 May to 20 June", to use in a sentence. */
const timeIn = ({due, label}) => due ? 'on ' + label : label.startsWith('until') ? label : 'from ' + label;
const plural = (count, word) => count + ' ' + word + (count === 1 ? '' : 's');

/** What you spent. account is what you paid it with, and nothing for your current account. */
function readSpent(book, form, amount) {
    const account = form.get('account') ?? BANK, category = form.get('newCategory').trim() || form.get('category') || '';
    if (same(category, SAVINGS)) return mistake('To put money away, choose Moved.');
    if (account === CARD && same(category, book.card.category)) return mistake('To pay off your card, choose Moved.');
    return {amount: -amount, account, category, text: form.get('text'), due: form.get('due') || null, plan: form.get('plan')};
}

/** What you received. Money that lands in your savings or on your card is not looked at by the rules of your bank. */
function readReceived(book, form, amount) {
    const payday = form.get('source') === 'payday', account = payday ? BANK : form.get('into') ?? BANK, own = form.get('source') ?? '';
    const category = payday ? change.salaryCategory(book) : own || ({[BANK]: '', [CARD]: 'Refund'}[account] ?? 'Income');
    return {amount, account, category, payday, text: form.get('incomeText').trim() || (payday ? 'Salary' : '')};
}

/** Money that went from one of your own accounts to another. See rowRecord() in changes.js for how that is saved. */
function readMoved(book, form, amount) {
    const from = form.get('from') ?? BANK, to = form.get('to');
    if (!to || from === to) return mistake('Choose where it came from and where it went. Those can\u2019t be the same.');
    if (to === CARD) return {amount: -amount, account: from, category: book.card.category, text: book.card.category};
    if (to === BANK) return {amount, account: BANK, category: SAVINGS, pot: from, text: 'From savings'};
    return {amount: -amount, account: from, category: SAVINGS, pot: to, text: from === BANK ? 'To savings' : 'Savings moved'};
}

/** Whether this can come into a budget. If not, it says why. was: the one in there already that gets this name. */
function mayGoIn(book, budget, name) {
    if ([UNSORTED, SAVINGS, INTEREST].some(own => same(own, name))) return `${name} means something else in the app. Choose another name.`;
    if (same(name, book.card?.category)) return `${name} is what you pay off on your card, so it can\u2019t be part of a budget.`;
    if (book.leftOut.some(one => same(one, name))) return `${name} does not count in your totals, so it can\u2019t be part of a budget.`;
    const other = budgetsFor(book, book.pay).find(other => other.id !== budget.id && covers(other, name) && (other.fixed || isShared(other)));
    return other && (other.fixed ? `${name} is a bill, so it can\u2019t be part of a budget.` : `${name} is part of another budget: ${nameOf(other)}.`);
}

/** A category that you typed just now can go right into one of your budgets: hair products in your groceries. */
function underBudget(book, form) {
    const typed = form.get('newCategory')?.trim(), budget = typed && book.budgets.find(other => other.id === form.get('under'));
    if (!budget) return {changes: []};
    const name = existingSpelling(book, typed), why = mayGoIn(book, budget, name) || (budgetsFor(book, book.pay).some(other => other.id !== budget.id && covers(other, name)) && `${name} has a budget of its own already.`);
    return why ? mistake(why) : {changes: covers(budget, name) ? [] : change.putInside(book, budget, name)};
}

/** Reads the add form. Returns {changes, row, payday}, or a mistake. */
export function readEntry(book, form) {
    const typed = readAmount(form.get('amount')), {today} = book;
    if (!typed) return mistake('Type an amount above zero, such as 24.99.');
    const date = form.get('when') === 'other' ? form.get('date') : form.get('when') ?? today;
    if (!isRealDate(date) || date > today) return mistake('That day still has to come. Add it once it happens.');

    const read = {out: readSpent, in: readReceived, move: readMoved}[form.get('kind')](book, form, typed);
    if (read.mistake) return read;
    const id = form.get('id'), {payday = false, ...entry} = read, {amount} = entry;
    if (entry.account === BANK) { // your bank knows about it too
        const earliest = earliestEntry(book);
        entry.account = null;
        if (earliest && date < earliest) return mistake(`Your statement already covers ${day(date, today)}, so that is counted.`);
        if (!id && book.cash.some(row => !row.typed && row.date === date && row.amount === amount)) return mistake(`Your statement already has ${rand(typed)} on ${day(date, today)}.`);
    }
    const own = entry.account === CARD ? {...book.card, name: 'your card'} : findPot(book, entry.account);
    if (own && date < own.from) return mistake(`You said on ${shortDay(own.from)} what ${own.name} ${entry.account === CARD ? 'owes' : 'has'}. What you did before that is in it already.`);
    const out = findPot(book, amount < 0 ? entry.account : entry.pot), old = id && book.rows.find(row => row.id === id);
    const left = out && out.saved - (old && old.date >= out.from ? changeIn(out, old) : 0);
    if (out && typed > left) return mistake(`There is ${rand(left)} in ${out.name}, so it can\u2019t be more than that.`);

    // What you split off stays as it is, unless the money did not go to a shop at all.
    const split = form.get('kind') === 'out' && old?.parts ? old.split : null, taken = sum(split ?? [], part => part.amount);
    if (split && typed <= taken) return mistake(`You split off ${rand(taken)} of it, so it has to be more than that.`);

    const under = amount < 0 && form.get('kind') === 'out' ? underBudget(book, form) : {changes: []};
    if (under.mistake) return under;

    const added = change.saveEntry(book, {...entry, id, date, split}), saved = added.find(c => c.value);
    const changes = [...added, ...under.changes, ...(payday && !id ? change.wasPaid(book, date) : [])];
    return {changes, payday, row: {...saved.value, id: saved.id, category: book.called(saved.value.chosen ?? UNSORTED)}};
}

/** "7.5", "7,5" or "7.5%" */
const percent = text => Number((text ?? '').replace(',', '.').replace('%', '').trim() || 0);

/** The interest that is filled in: the rate, and its steps. See stepsOn() in savings.js. */
export function ratesIn(form) {
    const rates = form.getAll('stepRate').map(percent);
    const higher = form.getAll('stepFrom').map((from, i) => ({from: readAmount(from) ?? 0, rate: rates[i]})).filter(({from, rate}) => from || rate).sort((a, b) => a.from - b.from);
    return {rate: percent(form.get('rate')), higher};
}

/** Whether a category can have this name. If another one has it already, the two become one: then joins is true. */
function readName(book, was, typed) {
    const name = typed.trim(), old = book.names.find(one => same(one.was, name)), hasPlan = category => book.budgets.some(budget => covers(budget, category) && !(budget.ends <= book.pay.start));
    const joins = !same(was, name) && categoryNames(book).some(other => same(other, name));
    if (!name) return mistake('Type a name.');
    if ([UNSORTED, SAVINGS, INTEREST].some(own => same(own, name))) return mistake(`${name} means something else in the app. Choose another name.`);
    if (old && !same(old.now, was)) return mistake(`${name} is the old name of ${old.now}. Choose another name.`);
    if (joins && hasPlan(was) && hasPlan(name)) return mistake(`${was} and ${name} both have a budget. Delete one of those first, and then they can be one.`);
    if (joins && [was, name].some(one => same(one, book.card?.category))) return mistake(`${book.card.category} is what you pay off on your card. That can\u2019t be one with something you buy.`);
    if (joins && book.leftOut.some(one => same(one, was)) !== book.leftOut.some(one => same(one, name))) return mistake('One of them is left out of your totals, and the other one counts. Make that the same first, under What counts.');
    return {joins, name: joins ? existingSpelling(book, name) : name};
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
        const typed = form.get('newCategory').trim(), place = typed || form.get('category') || '';
        const pot = !typed && place.startsWith('pot:') ? place.slice(4) : null, category = pot ? SAVINGS : place;
        const name = findPot(book, pot)?.name ?? category; // which of your savings, or the category
        const scope = form.get('scope');
        const margin = Number(form.get('margin')), under = underBudget(book, form);
        if (!category || same(category, UNSORTED)) return mistake('Choose a category, or type a new one.');
        if (row.parts && (pot || same(category, book.card?.category))) return mistake('This payment is split, and money you only move can\u2019t be. Put the parts back first.');
        if (under.mistake) return under;
        if (row.parts) return {changes: [...change.setCategory(book, row, category), ...under.changes], message: `The rest of it is now ${name}.`};
        if (scope === 'one') return {changes: [...change.setCategory(book, row, category, pot), ...under.changes], message: `This payment is now ${name}.`};
        if (!containsKeyword(normalise(row.text), normalise(form.get('keyword')))) {
            return mistake("The words must come from this payment's description, from the start of a word.");
        }
        if (!(margin >= 0 && margin <= 50)) return mistake('The margin must be between 0 and 50 percent.');
        const changes = change.saveRuleFrom(docs, book, row, {keyword: form.get('keyword'), category, margin: scope === 'any' ? null : margin, pot});
        return {changes: [...changes, ...under.changes], message: `${plural(change.countMoved(docs, book, changes), 'payment')} moved to ${name}. New ones will follow.`};
    },

    /** A part of a payment was for something else. */
    part({book}, form) {
        const row = book.rows.find(other => other.id === form.get('id')), was = form.get('was'), amount = readAmount(form.get('amount'));
        const category = existingSpelling(book, form.get('newCategory').trim() || form.get('category') || '');
        const [rest, ...parts] = inParts(row), others = parts.filter(part => !was || !same(part.category, was)), most = -row.amount + sum(others, part => part.amount);
        if (!amount) return mistake('Type how much of it was for something else, such as 24.99.');
        if (amount >= most) return mistake(`It has to be less than ${rand(most)}, or nothing is left for ${rest.category}.`);
        if (!category || same(category, UNSORTED)) return mistake('Choose what it was for, or type a new category.');
        if (same(category, SAVINGS) || same(category, book.card?.category)) return mistake('Money you only move, to your savings or your card, is a payment of its own. Add that with Moved.');
        if ([rest, ...others].some(part => same(part.category, category))) return mistake(`A part of it is ${category} already.`);
        const under = underBudget(book, form);
        if (under.mistake) return under;
        return {changes: [...change.savePart(book, row, was, {category, amount}), ...under.changes], message: `${rand(amount)} of it is ${category} now.`, fresh: row.id, rest: {category: rest.category, amount: most - amount}, row};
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

    /** Another name for a category. */
    rename({book}, form) {
        const was = form.get('was'), {joins, name, mistake: why} = readName(book, was, form.get('name'));
        if (why) return mistake(why);
        return {changes: was === name ? [] : change.renameCategory(book, was, name), message: joins ? `${was} is part of ${name} now.` : `The name is ${name} now.`,
            rows: joins ? [{says: `You have ${name} already. They become one, and only Undo can take them apart.`}] : []};
    },

    /** From a payday on: a budget, a bill, an income, or what you put away. If its category gets a name that is new, the payments come along. */
    budget({docs, book: before}, form) {
        const type = form.get('type'), old = type === 'budget' && before.budgets.find(other => other.id === form.get('id'))?.category, typed = form.get('category')?.trim();
        const isNewName = old && typed && old !== typed && (same(old, typed) || !categoryNames(before).some(name => same(name, typed)));
        const read = isNewName ? readName(before, old, typed) : {};
        if (read.mistake) return read;
        const renamed = isNewName ? change.renameCategory(before, old, typed) : [];
        const book = isNewName ? makeBook(change.applied(docs, renamed), before.today) : before;
        const pay = [book.pay, ...book.coming].find(other => other.start === form.get('pay'));
        const amount = readAmount(form.get('amount'));
        const since = pay === book.pay ? '' : ', from ' + startOf(pay);
        if (type === 'saving') {
            const pot = findPot(book, form.get('id'));
            if (amount === null) return mistake('Type an amount, or 0 to put nothing away.');
            return {plan: {pay, category: pot.category, id: pot.id}, changes: change.saveFromNowOn(book, {type, record: pot, pay, due: null}, amount), message: `${pot.name}: ${whole(amount)} every payday${since}.`};
        }
        const kind = form.get('kind') ?? 'everyday';
        const category = form.get('category').trim();
        const ignoreUnder = form.get('ignoreUnder')?.trim() ? readAmount(form.get('ignoreUnder')) : null;
        const dueDay = form.get('dueDay') ? Number(form.get('dueDay')) : null;
        if (!category || same(category, UNSORTED) || !amount) return mistake('Fill in a name and an amount above zero.');
        if (type === 'budget' && same(category, SAVINGS)) return mistake('What you save has its own row in the plan.');
        if (form.get('ignoreUnder')?.trim() && ignoreUnder === null) return mistake('"Don\'t count" must be an amount, or empty.');
        if (dueDay !== null && !(Number.isInteger(dueDay) && dueDay >= 1 && dueDay <= 31)) return mistake('The day must be between 1 and 31.');
        const shared = kind === 'bill' ? [] : form.get('sharing') ? sharedIn(form) : undefined, now = book.budgets.find(other => other.id === form.get('id'));
        const inside = form.has('called') ? form.get('called') === 'own' : undefined; // what you call a budget that is for more than one thing
        const wanted = {category, shared: shared ?? now?.shared, inside: inside ?? now?.inside};
        if (type === 'budget') {
            const others = budgetsFor(book, pay).filter(other => other.id !== form.get('id'));
            const pool = others.find(other => isShared(other) && covers(other, category));
            if (pool) return mistake(`${category} already shares a budget: ${nameOf(pool)}. Change that one.`);
            const busy = (wanted.shared ?? []).find(name => others.some(other => covers(other, name) && (other.fixed || isShared(other))));
            if (busy) return mistake(`${busy} is a bill, or shares another budget. It can't share this one.`);
            const why = sharedIn(form).map(name => mayGoIn(book, {id: form.get('id')}, name)).find(Boolean);
            if (kind !== 'bill' && why) return mistake(why);
        }
        const name = type === 'budget' ? nameOf(wanted) : category;
        const filledIn = {type, shared, inside, id: form.get('id'), category, kind, amount, dueDay, ignoreUnder: ignoreUnder || null, only: form.get('only') === 'yes', due: form.get('due') || null};
        const ahead = type === 'budget' && !filledIn.id && !filledIn.only && plannedLater(book.budgets, category, pay);
        const goesOn = ahead && kindOf(ahead) === kind && sameMembers(ahead, wanted);
        const plan = {pay, category, id: form.get('id') || (goesOn && ahead.id)};
        if (goesOn) return {plan, changes: change.saveBudget(book, filledIn, pay), message: `${name}: ${whole(amount)}${kind === 'daily' ? ' a day' : ''}. You planned it from ${shortDay(ahead.begins)}, now it starts ${pay === book.pay ? 'right away' : 'on ' + startOf(pay)}.`};
        return {plan, changes: [...renamed, ...change.saveBudget(book, filledIn, pay)], message: `${name}: ${whole(amount)}${kind === 'daily' ? ' a day' : ''}${filledIn.only ? ', just this time' : since}.`};
    },

    /** Something inside a budget. was is its name until now, or nothing if it is new. Another name takes its payments along. */
    inside({docs, book: before}, form) {
        const was = form.get('was'), typed = form.get('newCategory').trim() || form.get('category') || '';
        if (!typed) return mistake('Say what it is, such as Hair products.');
        const read = was && was !== typed ? readName(before, was, typed) : {};
        if (read.mistake) return read;
        const renamed = read.name ? change.renameCategory(before, was, read.name) : [];
        const book = read.name ? makeBook(change.applied(docs, renamed), before.today) : before;
        const budget = book.budgets.find(other => other.id === form.get('id')), name = read.name ?? existingSpelling(book, typed), all = nameOf(budget);
        const text = form.get('most').trim(), most = text ? readAmount(text) : null, {limit} = everydayLine(book, budget, book.pay);
        const why = !was && covers(budget, name) ? `${name} is in there already.` : mayGoIn(book, budget, name);
        if (why) return mistake(why);
        if (text && !most) return mistake('The most it can be is an amount, such as 150. Or leave it empty.');
        if (most > limit) return mistake(`All of ${all} is ${whole(limit)}, so it has to be less than that.`);
        return {plan: {pay: book.pay, category: budget.category, id: budget.id}, changes: [...renamed, ...change.putInside(book, budget, name, most)], name, limit,
            message: most ? `${name}: at most ${whole(most)} of ${all}.` : `${name} ${was ? 'is saved' : `is part of ${all} now`}.`};
    },

    /** Something that goes off every month becomes a bill. */
    regular({docs, book}, form) {
        const found = regularIn(book).find(one => one.words === form.get('words')), {pay} = book;
        const category = form.get('category').trim(), amount = readAmount(form.get('amount')), dueDay = Number(form.get('dueDay'));
        if (!found) return mistake('This does not go off every month any more.');
        if (!category || !amount || [UNSORTED, SAVINGS].some(name => same(name, category))) return mistake('Fill in a name and an amount above zero.');
        if (!(Number.isInteger(dueDay) && dueDay >= 1 && dueDay <= 31)) return mistake('The day must be between 1 and 31.');
        if (budgetsFor(book, pay).some(other => covers(other, category)) || same(category, book.card?.category) || plannedLater(book.budgets, category, pay)) {
            return mistake(`${category} is in your plan already. Give this one a name of its own.`);
        }
        return {plan: {pay, category}, changes: change.saveRegular(docs, book, found, {category, amount, dueDay}), message: `${category} is a bill now: ${whole(amount)} on the ${nth(dueDay)}.`};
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
        return {changes: change.savePayday(book, date, was), stay: true, message: was && book.paydays.includes(was) ? `Payday moved to ${day(date, book.today)}.` : was ? `Payday set: ${day(date, book.today)}. Your plan moved along.` : `Payday added: ${day(date, book.today)}.`};
    },

    /** New savings, or a change of the ones with this id. */
    pot({book}, form) {
        const id = form.get('id'), {today} = book;
        const read = name => form.get(name)?.trim() ? readAmount(form.get(name)) : 0, count = name => percent(form.get(name));
        const name = form.get('name').trim(), keep = form.get('keep') === 'yes', kind = form.get('kind') ?? 'normal';
        const [saved, target, monthly, putIn] = ['saved', 'target', 'monthly', 'putIn'].map(read);
        const [notice, by, until, interestDay] = [count('notice'), keep ? null : form.get('by') || null, form.get('until') || null, count('interestDay') || 1], {rate, higher} = ratesIn(form);
        if (!name) return mistake('Give it a name, such as Holiday.');
        if (book.pots.some(other => other.id !== id && !other.isGuess && same(other.name, name))) return mistake(`You already have savings with the name ${name}.`);
        if ([saved, target, monthly, putIn].includes(null)) return mistake('Those amounts are not all numbers, such as 5000.');
        if (!(rate >= 0 && rate <= 50)) return mistake('The interest is a number a year, such as 7.5.');
        if (!higher.every(step => step.from > 0 && step.rate > 0 && step.rate <= 50)) return mistake('Say from how much you get another rate, and which one, such as 30000 and 5.');
        if (!(Number.isInteger(interestDay) && interestDay >= 1 && interestDay <= 31)) return mistake('The day your bank adds the interest is a number from 1 to 31.');
        if (by && !(isRealDate(by) && by > today)) return mistake('The day you want to spend it still has to come.');
        if (kind === 'notice' && !(Number.isInteger(notice) && notice >= 1 && notice <= 365)) return mistake('Say how many days of notice your bank wants, such as 32.');
        if (kind === 'fixed' && !(until && isRealDate(until))) return mistake('Say on which day your money is free again.');
        const changes = change.savePot(book, {id, name, target, saved, keep, by, kind, notice, until, rate, higher, interestDay, always: form.get('always') === 'yes',
            putIn: form.get('putIn')?.trim() ? putIn : null, monthly, startsNow: form.get('starts') !== 'later'});
        const place = changes.at(-1).id;
        return {id: place === savedAs(FIRST) ? FIRST : place, changes, message: id ? `${name} is saved.` : `${name} is one of your savings now.`};
    },

    /** Something you are going to buy from your savings. Only its name and price have to be there. */
    spend({book}, form) {
        const [text, note, group, link, date] = ['text', 'note', 'group', 'url', 'date'].map(name => form.get(name)?.trim() || undefined);
        const pot = findPot(book, form.get('pot')), amount = readAmount(form.get('amount')), page = link && webPage(link);
        if (!text || !amount) return mistake('Say what it is and what it costs, such as 1200.');
        if (link && !page) return mistake('That is not a link. Copy it from the top of your browser, such as https://shop.co.za/bell.');
        if (date && !(isRealDate(date) && date >= book.today)) return mistake('Choose a day that still has to come.');
        if (date && pot.by && !pot.keep && date > pot.by) return mistake(`You want to have spent ${pot.name} by ${shortDay(pot.by)}. Choose a day before that.`);
        return {changes: change.saveSpend(book, pot, {id: form.get('id'), text, amount, note, url: page?.href, group, date}),
            message: `${text}: ${whole(amount)} from ${pot.name}${date ? ' on ' + shortDay(date) : ''}.`};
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
        const bought = form.get('bought') === 'yes' && owed > book.card?.owed;
        return {bought, changes: change.saveCard(book, {limit, owed, rate, category, statement: made && {made, due, least}, bought}), page: 'card',
            message: bought ? `${whole(owed - book.card.owed)} added as bought with your card. Tap To sort to say what it was.` : 'Your card is saved.'};
    },

    'what-if'({book}, form) {
        return {changes: change.saveSteady(book, findPot(book, form.get('pot')), Number(form.get('monthly')) * 100), message: 'That is your plan now.'};
    },

    rule({docs, book}, form) {
        if (!form.get('keyword').trim() || !form.get('category').trim()) return mistake('Fill in both the words and the category.');
        const changes = change.saveRule(book, {keyword: form.get('keyword'), category: form.get('category')});
        return {changes, message: `Rule saved. ${plural(change.countMoved(docs, book, changes), 'payment')} moved.`};
    },

    async import({docs, book}, form) {
        const file = form.get('file');
        try {
            const payments = readCsv(await openFile(file.name, await file.arrayBuffer()));
            if (isOtherAccount(book, payments)) return mistake('This file is about another account, because your payments of those days are not in it. Choose the one of your current account. Nothing was imported.');
            const plan = planImport(book, payments);
            const words = [plan.fresh.length ? plural(plan.fresh.length, 'payment') + ' added.' : 'Nothing new from the bank.'];
            if (plan.known) words.push(`${plan.known} ${plan.known === 1 ? 'was' : 'were'} already here.`);
            if (plan.replaced.length) words.push(`${plan.replaced.length} you typed in made way for the bank's.`);
            if (plan.waiting) words.push(`${plan.waiting} you typed in ${plan.waiting === 1 ? 'is' : 'are'} not at the bank yet, so kept.`);
            const changes = change.saveImport(plan), earlier = change.earlierPaydays(docs, book, changes);
            return {changes: [...changes, ...(earlier.length ? earlier : change.realPaydays(docs, book, changes)), ...change.cardAfterImport(docs, book, changes)], page: 'home', message: words.join(' ')};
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
    'remove-part': ({book}, {id, was}) => {
        const row = book.rows.find(other => other.id === id);
        return {changes: change.savePart(book, row, was, null), message: `Back with ${row.category}.`, fresh: id};
    },
    'take-out': ({book}, {id, was}) => {
        const budget = book.budgets.find(other => other.id === id);
        return {changes: change.takeOut(book, budget, was), message: `${was} is not part of ${nameOf(budget)} any more.`};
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
    'remove-payday': ({book}, {date}) => ({changes: change.removePayday(book, date), stay: true, message: `${shortDay(date)} is off your list.`}),
    'paid-early': ({book}, {date}) => ({changes: change.wasPaid(book, date), message: 'Everything starts over from ' + shortDay(date) + '.'}),
    'not-pay': ({book}, {id}) => ({changes: change.notPay(book, id), message: 'All right, nothing changes.'}),
    'close-pot': ({book}, {id}) => ({changes: change.closePot(book, findPot(book, id)), page: 'goal', message: `${findPot(book, id).name} is closed. Everything that happened with it stays.`}),
    'empty-pot': ({book}, {id}) => ({changes: change.emptyPot(book, findPot(book, id)), page: 'goal', message: `${findPot(book, id).name} is empty and closed. Everything that happened with it stays.`}),
    'reopen-pot': ({book}, {id}) => ({changes: change.reopenPot(book, findPot(book, id)), message: `${findPot(book, id).name} is open again.`}),
    'remove-pot': ({book}, {id}) => ({changes: change.removePot(findPot(book, id)), page: 'goal', message: `${findPot(book, id).name} is deleted.`}),
    'remove-spend': ({book}, {pot, id}) => ({changes: change.removeSpend(book, findPot(book, pot), id), message: 'That is off your list.'}),
    'gave-notice': ({book}, {pot, id}) => ({changes: change.gaveNotice(book, findPot(book, pot), id), message: 'Good. Your money is free when you need it.'}),
    /** The amount that gets you there in time, at every payday from the next one on. */
    'save-needed': ({book}, {pot: id}) => {
        const pot = findPot(book, id), amount = neededFor(book, forecast(book), pot);
        return {changes: change.saveEvery(book, pot, amount), message: `${pot.name}: ${whole(amount)} every payday, from ${startOf(book.coming[0] ?? book.pay)}.`};
    },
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

