// What slides in when you tap something. Each function returns the inside of the drawer.
// The forms are sent to forms.js.

import {html} from './html.js';
import {about, forInput, payment, rand, readAmount, shortBy, sum, whole} from './money.js';
import {addDays, day, daysBetween, monthLong, monthOf, shortDay, when} from './dates.js';
import {billsIn, budgetsIn, countsOn, DAYS_FOR_THE_BANK, dailyPlan, everydayLine, firstTime, forecast, goalProgress, planFor, recordsOf, timesOf, usualSpending} from './engine.js';
import {categoryNames, isIn, isWaitingForPay, lastSalary, makeBook, nextOrder} from './book.js';
import {applied} from './changes.js';
import {budgetsFor, covers, isShared, kindOf, listOf, membersOf, nameOf, plannedLater, thisTime, usualOn} from './plan.js';
import {keptFor} from './warnings.js';
import {FAR, finish, fold, paidOff, paymentLine, toRepay} from './pages.js';
import {cardAhead, interestOver, leastOf, paidOffOn, plannedOff, USUAL_RATE} from './card.js';
import {containsKeyword, findRule, normalise, same, SAVINGS, shortName, STARTER_BILLS, STARTERS, suggestKeyword, UNSORTED} from './rules.js';

const QUICK_CHOICES = 6;  // the ones you see at once: about two rows on a phone
const FIRST_TO_PICK = 7;

const radio = (name, value, label, checked, extra = '') => html`<label class="chip"><input type="radio" name="${name}" value="${value}" ${checked && html`checked`} ${extra}><span>${label}</span></label>`;

// ---------- Add a payment ----------

/** The first date you can still add something for. Before that, the statement is complete. */
export const earliestEntry = book => {
    const last = book.rows.find(row => !row.typed)?.date;
    return last ? addDays(last, -DAYS_FOR_THE_BANK) : null;
};

/** Your categories. Without a statement you have few, so then there are some to start with. */
function namesToPick(book, starters = STARTERS) {
    const own = categoryNames(book);
    return book.hasStatement ? own : [...own, ...starters.filter(name => !own.some(other => same(other, name)))];
}

/** Categories to tap: budgets first, then what you buy most. */
function choices(book) {
    const weight = new Map();
    const add = (category, amount) => weight.set(category, (weight.get(category) ?? 0) + amount);
    for (const row of book.rows) {
        // In a shop, and not a debit order.
        if (row.amount < 0 && (row.typed || normalise(row.text).startsWith('PURCH '))) add(row.category, 1);
    }
    budgetsFor(book, book.pay).filter(b => !b.fixed).forEach(b => membersOf(b).forEach(name => add(name, 1000)));
    if (!book.hasStatement) STARTERS.forEach(name => add(name, 0.5)); // before your bills
    return namesToPick(book).filter(name => !same(name, SAVINGS)).sort((a, b) => (weight.get(b) ?? 0) - (weight.get(a) ?? 0));
}

/** What your plan says you get this payday, also if you are paid a few days early. */
function expectedPay(book) {
    const salary = book.incomes.find(income => income.id === 'salary');
    const next = book.coming[0];
    const early = !isWaitingForPay(book) && next && daysBetween(book.today, next.start) <= 10;
    return salary ? thisTime(salary, early ? next : book.pay).amount || salary.amount : null;
}

/**
 * Made to be quick at the till: amount, what it was, done.
 * @param data {id} to change one, {bill, due} to pay a bill, or {kind} for a new one: out, in,
 *        payday, save, or card for something you paid off on your credit card
 */
export function entry({book, now}, data) {
    const bill = data.bill && now.toPay.find(b => b.budget.id === data.bill && (b.due ?? '') === data.due);
    const repays = data.kind === 'card';
    const sure = bill ? bill.budget.category : repays ? book.card.category : null; // then there is nothing to choose
    const old = data.id ? book.rows.find(row => row.id === data.id) : null;
    const saving = old && same(old.category, SAVINGS);
    const kind = old ? (saving && old.amount < 0 ? 'save' : old.amount > 0 ? 'in' : 'out') : data.kind === 'payday' ? 'in' : repays ? 'out' : data.kind ?? 'out';
    const salary = lastSalary(book);
    const amount = old ? Math.abs(old.amount) : bill ? bill.left : data.kind === 'payday' ? expectedPay(book) : repays ? plannedOff(book, book.pay) || null : null;
    const date = old?.date ?? book.today;
    const yesterday = addDays(book.today, -1);
    const names = choices(book);
    const chosen = kind !== 'out' ? null : sure ?? old?.category;
    const incomes = [...new Set(book.rows.filter(row => row.amount > 0 && ![UNSORTED, SAVINGS].includes(row.category)
        && !same(row.category, salary?.category)).map(row => row.category))].slice(0, 5);
    const pick = name => radio('category', name, name, chosen && same(chosen, name));
    return html`<h1 id="sheet-title">${old ? 'Change this payment' : bill ? sure : repays ? 'Paid off on my card' : 'Add a payment'}</h1>
        <form class="form entry" data-form="entry">
            ${old && html`<input type="hidden" name="id" value="${old.id}">`}
            ${bill && html`<input type="hidden" name="due" value="${bill.due ?? ''}">`}
            <fieldset class="switcher three" ${sure && html`hidden`}><legend class="hidden">What happened?</legend>
                ${[['out', 'Spent'], ['in', 'Received'], ['save', 'Saved']].map(([value, label]) =>
                    html`<label><input type="radio" name="kind" value="${value}" ${kind === value && html`checked`}><span>${label}</span></label>`)}</fieldset>
            <label class="big-amount"><span class="hidden">Amount in rand</span><span aria-hidden="true">R</span>
                <input type="text" inputmode="decimal" name="amount" value="${forInput(amount)}" placeholder="0" required ${!bill && html`autofocus`} autocomplete="off" maxlength="12"></label>
            <p class="effect" data-effect aria-live="polite" hidden></p>
            <div class="only-out group" ${sure && html`hidden`}>
                <label><span class="hidden">What was it?</span><input type="text" name="text" value="${sure ?? (old && kind === 'out' ? old.text : '')}" placeholder="What was it?" maxlength="80" autocomplete="off" autocapitalize="sentences" enterkeyhint="done"></label>
                <fieldset><legend class="hidden">Category</legend><div class="chips">${names.slice(0, QUICK_CHOICES).map(pick)}</div>
                    <details class="more-choices" ${old && kind === 'out' && names.indexOf(old.category) >= QUICK_CHOICES && html`open`}><summary>More</summary><div class="chips">${names.slice(QUICK_CHOICES).map(pick)}</div>
                        <label class="new-category">Or a new one<input type="text" name="newCategory" maxlength="50" autocomplete="off"></label></details></fieldset></div>
            <div class="only-in group">
                <fieldset><legend class="hidden">Where from?</legend><div class="chips">
                    ${radio('source', 'payday', 'Payday', data.kind === 'payday' || (old && same(old.category, salary?.category ?? 'Income')))}
                    ${radio('source', SAVINGS, 'From savings', saving)}
                    ${incomes.map(name => radio('source', name, name, old && same(old.category, name)))}
                    ${radio('source', '', 'Something else', old && kind === 'in' && old.category === UNSORTED)}</div></fieldset>
                <label><span class="hidden">What was it?</span><input type="text" name="incomeText" value="${old && kind === 'in' ? old.text : ''}" placeholder="What was it? (you can skip this)" maxlength="80" autocomplete="off"></label></div>
            <fieldset><legend class="hidden">When</legend><div class="chips when">
                ${radio('when', book.today, 'Today', date === book.today)}
                ${(earliestEntry(book) ?? '') <= yesterday && radio('when', yesterday, 'Yesterday', date === yesterday)}
                ${radio('when', 'other', 'Another day', date < yesterday)}</div>
                <label class="other-day"><span class="hidden">Which day</span><input type="date" name="date" max="${book.today}" min="${earliestEntry(book) ?? ''}" value="${date}"></label></fieldset>
            <div class="actions"><button type="submit" data-add>${old ? 'Save' : 'Add'}</button></div></form>
        ${old && html`<button type="button" class="link danger" data-do="remove-entry" data-id="${old.id}">Delete</button>`}`;
}

/** Says what a payment does, before you save it. changes: what saving it would change. */
export function effectOf({docs, book, now}, changes, row) {
    const after = makeBook(applied(docs, changes), book.today);
    const then = forecast(after);
    const parts = [];
    let over = false;
    if (same(row.category, SAVINGS)) {
        parts.push(`${after.goal.name}: ${whole(after.goal.saved)}${after.goal.target ? ' of ' + whole(after.goal.target) : ' saved'}.`);
    } else if (after.pay.start !== book.pay.start) {
        return {over, text: `Payday. Everything starts over from ${shortDay(after.pay.start)}, and the money lasts until ${shortDay(after.pay.end)}.`};
    }
    const budget = budgetsFor(after, after.pay).find(b => row.amount < 0 && covers(b, row.category));
    if (after.card?.owed < book.card?.owed) {
        parts.push(after.card.owed ? `Your card: ${about(after.card.owed)} to go.` : 'That pays off your card.');
    } else if (budget && !budget.fixed) {
        const name = nameOf(budget);
        const line = everydayLine(after, budget, after.pay);
        if (line.byDay && line.begun) {
            const spent = dailyPlan(after, line).list.find(d => d.date === row.date)?.spent ?? 0;
            over = spent > line.aDay;
            parts.push(`${name}: ${about(spent)} of ${whole(line.aDay)} ${row.date === book.today ? 'today' : 'that day'}.`);
        } else if (!line.skipped && !line.byDay) {
            over = line.over > 0;
            parts.push(over ? `${name}: ${about(line.over)} over the ${whole(line.limit)}.` : `${name}: ${whole(line.left)} of ${whole(line.limit)} left.`);
        }
    } else if (budget) {
        const bill = billsIn(after, after.pay).find(b => b.budget.id === budget.id && b.paidOn === row.date);
        if (bill) parts.push(bill.paid ? `This pays ${budget.category}.` : `${budget.category}: ${about(bill.left)} still to pay.`);
    }
    if (then.afterBills !== now.afterBills || then.free !== now.free) {
        if (then.free < 0) over = over || row.amount < 0;
        parts.push(then.free < 0 ? `That leaves you ${shortBy(then.free)} short${then.afterBills < 0 ? '' : ' for ' + keptFor(then)}.` : `Leaves ${whole(then.perDay)} a day until payday.`);
    }
    return {over, text: parts.join(' ')};
}

/**
 * Says what a budget does to what you have left, before you save it. A budget keeps money
 * aside, but only the part that you have not spent yet.
 * @param id the budget you are changing, if there is one already
 */
export function effectOfPlan({docs, book, now}, changes, {pay, category, id}) {
    const after = makeBook(applied(docs, changes), book.today);
    // Budgets of its own that a category gives up to share this one.
    const replaced = book.budgets.filter(budget => budget.id !== id && changes.some(change => change.doc === 'budgets' && change.id === budget.id
        && (change.value === null || (change.value.ends === pay.start && budget.ends !== pay.start))))
        .map(budget => `This replaces the ${whole(usualOn(budget, budget.begins > pay.start ? budget.begins : pay.start))}${budget.perDay ? ' a day' : ''} you had for ${nameOf(budget)}${budget.begins > pay.start ? ' from ' + shortDay(budget.begins) : ''}.`);
    const {over, text} = whatItDoes({book, now}, after, pay, category);
    const [was, is] = [book, after].map(one => one.card && same(one.card.category, category) ? cardEnds(one) : '');
    return {over, text: [...replaced, text, is !== was && is && `Your card is then ${is}.`].filter(Boolean).join(' ')};
}

/** "paid off on Fri 19 Feb", to use in a sentence. Nothing if there is nothing to pay off. */
function cardEnds(book) {
    const date = paidOffOn(cardAhead(book));
    return !book.card.owed ? '' : !date ? 'never paid off' : daysBetween(book.today, date) < FAR ? 'paid off on ' + day(date, book.today) : 'paid off in ' + monthLong(monthOf(date));
}

/** The same while you fill in your card. */
export function effectOfCard({docs, book}, changes) {
    const ends = cardEnds(makeBook(applied(docs, changes), book.today));
    return {text: ends && `With what you plan now it is ${ends}.`};
}

function whatItDoes({book, now}, after, pay, category) {
    if (pay.start !== book.pay.start) {
        const [was, is] = [planFor(book, pay).left, planFor(after, after.coming.find(other => other.start === pay.start)).left];
        const say = left => left < 0 ? shortBy(left) + ' too much' : whole(left) + ' not planned';
        return {over: is < 0, text: was === is ? '' : `That makes the plan from ${shortDay(pay.start)} ${say(is)}. It is ${say(was)} now.`};
    }
    const lineOf = book => budgetsIn(book, book.pay).everyday.find(line => covers(line.budget, category) && !line.skipped);
    const [before, line] = [lineOf(book), lineOf(after)];
    const then = forecast(after);
    if (then.free === now.free && before?.limit === line?.limit) return {text: ''};
    const parts = [];
    if (line?.over) parts.push(`You already spent ${about(line.spent)}, so this is ${about(line.over)} over.`);
    else if (line) parts.push(`${line.spent > 0 ? `You spent ${about(line.spent)} of it. The other ` : ''}${whole(line.left)} is set aside until ${book.pay.known ? shortDay(book.pay.end) : 'payday'}.`);
    const say = ({free}) => free < 0 ? shortBy(free) + ' short' : whole(free) + ' to spend';
    if (!isWaitingForPay(book)) parts.push(then.free === now.free ? 'What you have left stays the same.' : `You go from ${say(now)} to ${say(then)}.`);
    return {over: then.free < 0 && then.free < now.free, text: parts.join(' ')};
}

// ---------- A payment from the bank ----------

/** Where it can go: where it is now, then the most likely ones, and savings last. */
function placesFor(book, row) {
    const cameIn = name => book.rows.filter(other => other.amount > 0 && same(other.category, name)).length;
    const names = row.amount > 0 ? choices(book).sort((a, b) => cameIn(b) - cameIn(a)) : choices(book);
    return [row.category, ...names.filter(name => !same(name, row.category)), ...(same(row.category, SAVINGS) ? [] : [SAVINGS])].filter(name => name !== UNSORTED);
}

/** What to do with others like it is only asked if there is something to do, see live() in app.js. */
export function paymentSheet({book}, {id}) {
    const row = book.rows.find(other => other.id === id);
    const names = placesFor(book, row);
    const pick = name => radio('category', name, name, same(name, row.category));
    return html`<h1 id="sheet-title">${shortName(row.text)}</h1>
        <p class="sheet-amount">${payment(row.amount)}</p>
        <p class="muted">${day(row.date, book.today)}${row.byHand && ', sorted by you'}<br><span class="raw">${row.text}</span></p>
        <form class="form" data-form="categorise"><input type="hidden" name="id" value="${row.id}">
            <fieldset><legend>Put it under</legend><div class="chips">${names.slice(0, QUICK_CHOICES).map(pick)}</div>
                <details class="more-choices"><summary>More</summary><div class="chips">${names.slice(QUICK_CHOICES).map(pick)}</div>
                    <label class="new-category">Or a new one<input type="text" name="newCategory" maxlength="50" autocomplete="off"></label></details></fieldset>
            <div class="group" data-then ${!row.byHand && html`hidden`}>
                <fieldset><legend>Do the same for others, now and later?</legend>
                    ${[['any', 'All that look like this'], ['similar', 'Only around this amount'], ['one', 'Only this one']].map(([value, label]) => html`
                        <label class="choice"><input type="radio" name="scope" value="${value}" ${value === (amountVaries(book, row) ? 'any' : 'similar') && html`checked`}>
                            <span>${label}</span></label>`)}</fieldset>
                <div data-preview></div>
                <details class="fine-tune"><summary>What counts as alike</summary>
                    <label>Words in the bank's description<input type="text" name="keyword" value="${suggestKeyword(row.text)}" autocomplete="off"></label>
                    <label>"Around this amount" means within (%)<input type="number" name="margin" value="7.5" min="0" max="50" step="0.5"></label></details>
                <div class="actions"><button type="submit">Save</button></div></div></form>
        ${row.byHand && html`<button type="button" class="link" data-do="let-rules-decide" data-id="${row.id}">Let my rules decide again</button>`}`;
}

/** A shop costs something different every time. A person or a bill is often the same amount. */
function amountVaries(book, row) {
    const words = suggestKeyword(row.text);
    return normalise(row.text).startsWith('PURCH ')
        || book.rows.filter(other => other.category === UNSORTED && !other.typed && suggestKeyword(other.text) === words).length > 1;
}

/** The payments a rule like this would take along, without changing anything. */
export function preview({book}, {row, keyword, scope, margin}) {
    if (scope === 'one') return '';
    const words = normalise(keyword);
    // A pretend rule, first in the list so that it wins a tie with the one it would replace.
    const rule = {keyword: words, category: '', amount: scope === 'any' ? null : row.amount, margin, order: nextOrder(book.rules)};
    const rows = book.rows.filter(other => !other.typed && containsKeyword(normalise(other.text), words)
        && (other.id === row.id || (!other.byHand && findRule(other.text, other.amount, [rule, ...book.rules]) === rule)));
    return html`<div class="preview">${rows.length ? html`<p><strong>${rows.length} ${rows.length === 1 ? 'payment' : 'payments'}</strong> so far:</p>
        <ul>${rows.slice(0, 4).map(other => html`<li><span>${shortDay(other.date)}</span><span class="line-note">${other.category === UNSORTED ? 'To sort' : other.category}</span><span class="line-amount">${payment(other.amount)}</span></li>`)}</ul>
        ${rows.length > 4 && html`<p class="line-note">and ${rows.length - 4} more</p>`}` : html`<p>No payment has those words.</p>`}</div>`;
}

// ---------- The plan: a budget, a bill, an income or your savings ----------

const start = word => word[0].toUpperCase() + word.slice(1);
const stretch = pay => shortDay(pay.start) + ' to ' + shortDay(addDays(pay.end, -1));

/**
 * Add something to the plan, or change it. There is one question, asked the same way for all of
 * it: is this just for this time, or from then on?
 * @param data {type, id} and when: {pay} or {key}. {scope} is 'once' or 'on'. {kind} for a new one
 */
export function budgetSheet({book}, {type = 'budget', id, category, kind = 'everyday', key, pay: from, scope}) {
    const record = recordsOf(book, type).find(other => other.id === id);
    const known = [book.pay, ...book.coming];
    const wanted = known.find(pay => pay.start === from) ?? book.pay;
    if (!record && type === 'budget' && category === undefined) return pickCategory(book, wanted, kind);
    const heading = (record && nameOf(record)) ?? (category || null) ?? (type === 'income' ? 'Add income' : kind === 'bill' ? 'Add a bill' : 'Add a budget');
    const title = html`<h1 id="sheet-title">${heading}</h1>`;
    if (!record) {
        const ahead = type === 'budget' && category && plannedLater(book.budgets, category, wanted);
        return html`${title}${ahead ? html`<p class="muted">You planned ${whole(usualOn(ahead, ahead.begins))}${ahead.perDay && ' a day'}${isShared(ahead) && ' for ' + nameOf(ahead)} from ${shortDay(ahead.begins)}. Save it here and it starts ${wanted === book.pay ? 'now' : 'on ' + shortDay(wanted.start)}. It stays one budget.</p>`
            : category && html`<p class="muted">${kind === 'bill' ? 'New bill' : 'New budget'}. Everything in this category counts.</p>`}${
            fromThenOn(book, {type, pay: wanted, due: null, ahead}, ahead ? kindOf(ahead) : kind, category)}`;
    }
    if (record.ends === from && from) return html`${title}<p>Stops from ${shortDay(from)}.</p><div class="actions"><button type="button" data-do="undo-from" data-type="${type}" data-id="${id}" data-pay="${from}">Keep it</button></div>`;

    const times = timesOf(book, type, record);
    const time = times.find(other => other.key === key) ?? times.find(other => other.pay.start === from) ?? (from ? null : firstTime(book, type, record));
    if (!time) return html`${title}${fromThenOn(book, {type, record, pay: wanted, due: null}, kindOf(record))}`;
    // Open where the number you see comes from, or you would change one that does nothing now.
    const once = scope ? scope === 'once' : thisTime(record, time.pay, time.due).any;
    return html`${title}
        ${from && !scope ? html`<p class="muted">${start(time.label)}</p>` // you came from that payday
        : times.length > 1 && html`<fieldset class="when"><legend class="hidden">When</legend><div class="chips">${times.map(other => radio('time', other.key, start(other.label), other.key === time.key))}</div></fieldset>`}
        <fieldset class="switcher scope"><legend class="hidden">For how long?</legend>
            <label><input type="radio" name="scope" value="once" ${once && html`checked`}><span>Just this time</span></label>
            <label><input type="radio" name="scope" value="on" ${!once && html`checked`}><span>${time.pay === book.pay ? 'From now on' : 'From ' + shortDay(time.pay.start) + ' on'}</span></label></fieldset>
        <div class="scope-once">${justOnce(book, time)}</div>
        <div class="scope-on">${fromThenOn(book, time, kindOf(record))}</div>`;
}

/**
 * A budget follows a category, so first you tap which one, with what you spent on it since
 * payday. A name of your own works too: that is a new category, with nothing in it yet.
 */
function pickCategory(book, pay, kind) {
    const plan = budgetsFor(book, pay);
    const planned = category => plan.find(budget => covers(budget, category));
    const isBill = kind === 'bill';
    const bySpent = pay === book.pay && !isBill; // for a bill, or a payday to come, it says what is usual
    const cost = item => bySpent ? item.spent : item.usual;
    const all = toBudgetFor(book, isBill ? STARTER_BILLS : STARTERS).sort((a, b) => cost(b) - cost(a));
    const row = (name, note, more) => html`<button type="button" class="line go" data-open="budget" ${more}><span class="line-main"><span class="line-name">${name}</span></span><span class="line-note">${note}</span></button>`;
    const taken = all.filter(item => planned(item.name));
    const free = all.filter(item => !planned(item.name)).map(item => {
        const ahead = plannedLater(book.budgets, item.name, pay);
        return row(item.name, ahead ? 'From ' + shortDay(ahead.begins) : cost(item) ? about(cost(item)) : '', html`data-category="${item.name}" data-kind="${kind}" data-pay="${pay.start}"`);
    });
    const another = html`<button type="button" class="line add-row" data-open="budget" data-category="" data-kind="${kind}" data-pay="${pay.start}">${isBill ? 'A new bill' : 'Something else'}</button>`;
    return html`<h1 id="sheet-title">${isBill ? 'Which bill?' : 'A budget for what?'}</h1>
        ${all.some(cost) && html`<p class="muted">${bySpent ? `With what you spent since ${shortDay(pay.start)}.` : 'With what you usually spend in a month.'}</p>`}
        <div class="brief">${isBill && another}${fold(free, FIRST_TO_PICK)}${!isBill && another}</div>
        ${taken.length > 0 && html`<details><summary>Already in your plan (${taken.length})</summary>${taken.map(({name}) => {
            const budget = planned(name);
            return row(name, whole(usualOn(budget, pay.start)) + (budget.perDay ? ' a day' : '') + (isShared(budget) ? ', shared' : ''), html`data-id="${budget.id}" data-pay="${pay.start}"`);
        })}</details>`}`;
}

/** The categories you can make a budget for, and what they cost you. The most expensive first. */
function toBudgetFor(book, starters) {
    const {perMonth} = usualSpending(book);
    const isOnlyIn = category => { const rows = book.rows.filter(row => same(row.category, category)); return rows.length > 0 && rows.every(row => row.amount > 0); };
    return namesToPick(book, starters).filter(name => !same(name, SAVINGS) && !book.leftOut.some(other => same(other, name)) && !isOnlyIn(name))
        .map(name => ({name, spent: spentIn(book, name, book.pay), usual: perMonth(name) ?? 0})).sort((a, b) => b.usual - a.usual);
}

const FIRST_TO_SHARE = 5;

/** Which other categories use the same budget. A bill can't, and neither can one that shares another budget already. */
function shareBox(book, budget, name, pay, id) {
    const shared = budget?.shared ?? [];
    const isTaken = category => book.budgets.some(other => other.id !== id && (other.only ? isIn(pay, other.only) : !(other.ends <= pay.start))
        && covers(other, category) && (other.fixed || (isShared(other) && !covers(other, name))));
    const isOn = category => shared.some(other => same(other, category));
    const names = toBudgetFor(book).map(item => item.name).filter(other => !same(other, name) && (isOn(other) || !isTaken(other)));
    names.sort((a, b) => Number(isOn(b)) - Number(isOn(a)));
    const chip = other => html`<label class="chip"><input type="checkbox" name="shared" value="${other}" ${isOn(other) && html`checked`}><span>${other}</span></label>`;
    const first = Math.max(FIRST_TO_SHARE, shared.length);
    return names.length > 0 && html`<details class="more not-bill"><summary>${shared.length ? 'Shared with ' + listOf(shared) : 'Share it with another category'}</summary>
        <input type="hidden" name="sharing" value="yes">
        <fieldset><legend class="hidden">Share it with</legend><div class="chips">${names.slice(0, first).map(chip)}</div>
            ${names.length > first && html`<details class="more-choices"><summary>More</summary><div class="chips">${names.slice(first).map(chip)}</div></details>`}</fieldset>
        <p class="line-note" data-share aria-live="polite"></p></details>`;
}

/** What sharing means for these categories, while you choose them. */
export function shareNote({book}, form) {
    const names = [form.get('category').trim(), ...form.getAll('shared')];
    if (names.length < 2) return 'They get one amount together. What one uses, the other can\u2019t.';
    const {perMonth} = usualSpending(book);
    const [amount, spent, usual] = [readAmount(form.get('amount')), sum(names, name => spentIn(book, name, book.pay)), sum(names, name => perMonth(name) ?? 0)];
    return [amount && `Split evenly that is ${about(amount / names.length)}${form.get('kind') === 'daily' ? ' a day' : ''} each, but one can use more and leave less for the ${names.length > 2 ? 'others' : 'other'}.`,
        form.get('pay') === book.pay.start && spent > 0 && `Together you spent ${about(spent)} since ${shortDay(book.pay.start)}.`,
        usual > 0 && `Usually that is about ${about(usual)} a month.`].filter(Boolean).join(' ');
}

/** What went to a category in one stretch. */
const spentIn = (book, category, pay) => sum(book.rows.filter(row => row.amount < 0 && isIn(pay, row.date) && same(row.category, category)), row => -row.amount);

const hidden = values => Object.entries(values).map(([name, value]) => value != null && html`<input type="hidden" name="${name}" value="${value}">`);

/** Filled in while you type, see effectOfPlan. */
const effect = html`<p class="effect" data-effect aria-live="polite" hidden></p>`;

function justOnce(book, time) {
    const {type, record, pay, due, key} = time;
    const {once, usual, from, skip, any} = thisTime(record, pay, due);
    const kind = kindOf(record);
    const aDay = kind === 'daily' ? ' a day' : '';
    const guess = countsOn(book, time);
    const note = once !== null ? `Usually ${whole(usual)}${aDay}.` : guess !== usual ? `That is what it was the last time. Your plan says ${whole(usual)}.` : '';
    return html`<form class="form" data-form="once">${hidden({type, id: record.id, key})}
            <fieldset><legend class="hidden">Does it count?</legend><div class="chips">
                ${radio('use', 'yes', 'It counts', !skip)}
                ${radio('use', 'no', 'Leave it out', skip)}</div></fieldset>
            <label class="only-used"><span>Amount${aDay} (R)</span><input type="text" inputmode="decimal" name="amount" value="${forInput(once ?? guess)}" autocomplete="off">
                <span class="line-note">${note}</span></label>
            ${type === 'budget' && kind !== 'bill' && html`<label class="only-used">Starts on<input type="date" name="from" min="${pay.start}" max="${addDays(pay.end, -1)}" value="${from ?? pay.start}">
                <span class="line-note">What you spend before that day does not count for it.</span></label>`}
            ${effect}<div class="actions"><button type="submit">Save</button>
                ${any && html`<button type="button" class="quiet" data-do="as-usual" data-type="${type}" data-id="${record.id}" data-key="${key}">Back to usual</button>`}</div></form>`;
}

/** @param ahead a budget of this name that you planned for later: then its answers are filled in */
function fromThenOn(book, {type, record, pay, due, ahead}, kind, category = '') {
    const now = pay === book.pay;
    const name = record?.category ?? category;
    const usual = type === 'budget' ? usualSpending(book).perMonth(name) : null;
    const spent = type === 'budget' && now ? spentIn(book, name, pay) : 0;
    const amount = record ? usualOn(record, pay.start) : ahead ? usualOn(ahead, ahead.begins) : null;
    const before = record && !now && usualOn(record, addDays(pay.start, -1));
    const seen = [...new Set(book.rows.filter(row => row.amount < 0 && same(row.category, record?.category)).map(row => row.date))].slice(0, 4);
    const nameBox = !record && name ? html`<input type="hidden" name="category" value="${name}">`
        : html`<label>${type === 'budget' && record ? 'Category' : 'What is it?'}<input type="text" name="category" value="${name}" required maxlength="50" autocomplete="off">
            ${type === 'budget' && !record && html`<span class="line-note">A new category. Choose it when you add a payment, and it counts here.</span>`}</label>`;
    const isBill = kind === 'bill';
    const guess = isBill && record ? countsOn(book, {record, pay, due}) : null;
    const last = isBill && !record && book.rows.find(row => row.amount < 0 && same(row.category, name));
    const note = before && before !== amount ? whole(before) + ' before that.'
        : type === 'income' ? record?.last && `${rand(record.last.amount)} came in on ${shortDay(record.last.date)}.`
        : isBill ? guess !== null && guess !== amount ? `It was ${about(guess)} the last time, so the app counts on that.` : last && `It was ${about(-last.amount)} on ${shortDay(last.date)}.`
        : !isShared(record ?? ahead ?? {category: name}) && [spent > 0 && `You spent ${about(spent)} since ${shortDay(pay.start)}.`, usual !== null && `Usually about ${about(usual)} a month.`].filter(Boolean).join(' ');
    const amountBox = html`<label><span>Amount (R)</span><input type="text" inputmode="decimal" name="amount" value="${forInput(amount)}" required autocomplete="off">
        <span class="line-note">${note}</span></label>`;
    // Someone who taps Add a bill does not have to say again that it is one.
    const kindBox = type === 'budget' && (isBill && !record ? hidden({kind}) : html`
        <fieldset><legend>Kind</legend><div class="chips">
            ${radio('kind', 'everyday', 'Per payday', kind === 'everyday')}
            ${radio('kind', 'daily', 'Per day', kind === 'daily')}
            ${radio('kind', 'bill', 'Bill', isBill)}</div></fieldset>`);
    const dayBox = type === 'budget' && html`<label class="only-bill">Day of the month it goes off<span class="line-note">Empty means right after payday.</span><input type="number" name="dueDay" min="1" max="31" inputmode="numeric" value="${(record ?? ahead)?.dueDay ?? ''}">
            ${seen.length > 0 && html`<span class="line-note">Last seen ${seen.map(shortDay).join(', ')}</span>`}</label>`;
    const small = type === 'budget' && html`<label class="only-everyday">Don't count single buys under (R)<input type="text" inputmode="decimal" name="ignoreUnder" value="${forInput((record ?? ahead)?.ignoreUnder)}" autocomplete="off"></label>`;
    const share = type === 'budget' && shareBox(book, record ?? ahead, name, pay, record?.id);
    const howLong = (!record || record.only) && html`<fieldset><legend>For how long?</legend><div class="chips">
        ${radio('only', 'no', now ? 'Every payday' : 'From ' + shortDay(pay.start) + ' on', !record?.only)}
        ${radio('only', 'yes', now && pay.known ? 'Only until ' + shortDay(pay.end) : now ? 'Only this payday' : 'Only ' + stretch(pay), record?.only)}</div></fieldset>`;
    const what = type === 'income' ? 'Name' : isBill ? 'Name, kind and day' : 'Name, kind and small buys';
    return html`<form class="form" data-form="budget">${hidden({type, id: record?.id, pay: pay.start, due})}
            ${type === 'saving' ? amountBox : record ? html`${amountBox}${howLong}<div class="extras">${share}<details class="more"><summary>${what}</summary><div class="group">${nameBox}${kindBox}${dayBox}${small}</div></details></div>`
            : html`${nameBox}${amountBox}${kindBox}${dayBox}${howLong}${type === 'budget' && html`<div class="extras not-bill">${share}<details class="more only-everyday"><summary>Small buys</summary>${small}</details></div>`}`}
            ${effect}<div class="actions"><button type="submit">Save</button></div></form>
        ${record && type !== 'saving' && (record.later?.[pay.start] !== undefined && !now
            ? html`<button type="button" class="link" data-do="undo-from" data-type="${type}" data-id="${record.id}" data-pay="${pay.start}">Don't change it from ${shortDay(pay.start)}</button>`
            : html`<button type="button" class="link danger" data-do="stop" data-type="${type}" data-id="${record.id}" data-pay="${pay.start}">${now || record.only ? 'Delete' : 'Stop from ' + shortDay(pay.start)}</button>`)}`;
}

/** Pick which one should be different, for the button under Changes. It says what you will see there. */
const pickBudget = ({book}) => html`<h1 id="sheet-title">What will be different?</h1><div class="brief">
    ${['income', 'budget', 'saving'].flatMap(type => recordsOf(book, type).map(record => {
        const time = firstTime(book, type, record);
        if (!time) return '';
        const {once, skip} = thisTime(record, time.pay, time.due);
        return html`<button type="button" class="line go" data-open="budget" data-type="${type}" data-id="${record.id}" data-scope="once">
            <span class="line-main"><span class="line-name">${nameOf(record)}</span></span><span class="line-amount">${skip ? html`<small>Left out</small>`
            : html`${about(once ?? countsOn(book, time))}${record.perDay && html` <small>a day</small>`}`}</span></button>`;
    }))}</div>`;

/** Everything you expect to come in. */
const incomes = ({book}) => {
    const next = book.coming[0] ?? book.pay;
    return html`<h1 id="sheet-title">Income</h1><p class="muted">${book.coming.length ? 'What you expect on ' + day(next.start, book.today) + '.' : 'What you expect every payday.'}</p>
        ${book.incomes.map(record => html`<button type="button" class="line go" data-open="budget" data-type="income" data-id="${record.id}" data-pay="${next.start}">
            <span class="line-main"><span class="line-name">${record.category}</span></span><span class="line-amount">${whole(thisTime(record, next).amount)}</span></button>`)}
        <button type="button" class="line add-row" data-open="budget" data-type="income" data-pay="${next.start}">Add income</button>`;
};

// ---------- Paydays, goal, files ----------

export function paydays({book}) {
    const {today} = book;
    const coming = book.paydays.filter(date => date > today);
    const past = book.paydays.filter(date => date <= today).reverse();
    const line = date => html`<li><details class="payday"><summary><span class="line-name">${day(date, today)}</span>
            <span class="line-note">${date === book.pay.start ? 'started this stretch' : when(date, today)}</span></summary>
        <form data-form="payday" class="inline"><input type="hidden" name="was" value="${date}"><input type="date" name="date" value="${date}" required aria-label="Move to">
            <button type="submit">Move</button><button type="button" class="quiet" data-do="remove-payday" data-date="${date}">Remove</button></form></details></li>`;
    return html`<h1 id="sheet-title">Your paydays</h1>
        <p class="muted">On each of these days your budgets and bills start over.</p>
        <form data-form="payday" class="inline"><input type="date" name="date" required min="${addDays(today, 1)}" aria-label="New payday"><button type="submit">Add</button></form>
        <h2>To come</h2>${coming.length ? html`<ul class="paydays">${coming.map(line)}</ul>` : html`<p class="muted">None yet.</p>`}
        ${past.length > 0 && html`<details><summary>Earlier (${past.length})</summary><ul class="paydays">${past.map(line)}</ul></details>`}`;
}

export function goalSheet({book}) {
    const {goal} = book;
    const field = (name, label, value, note) => html`<label>${label}<input type="text" inputmode="decimal" name="${name}" value="${value ? forInput(value) : ''}" placeholder="0" autocomplete="off">${note && html`<span class="line-note">${note}</span>`}</label>`;
    return html`<h1 id="sheet-title">Your goal</h1><form class="form" data-form="goal">
        <label>What is it for?<input type="text" name="name" value="${goal.name}" maxlength="60" required autocomplete="off"></label>
        ${field('target', 'Target (R)', goal.target)}
        ${!goal.target && field('monthly', 'I plan to save every payday (R)', goal.usually)}
        ${field('saved', 'Saved so far (R)', goal.saved, 'After this it follows your payments: what you add as Saved, and transfers with "Savings" in the name.')}
        <div class="actions"><button type="submit">Save</button></div></form>`;
}

/** When you get there, and a slider to see what more or less would do. */
export function finishSheet(c) {
    const {book} = c, {goal} = book;
    const {remaining} = goalProgress(goal);
    const {leftOver} = usualSpending(book);
    return html`<h1 id="sheet-title">When you get there</h1>
        <form class="what-if" data-form="what-if"><p id="finish">${finish(c, goal.usually)}</p>
            <input type="range" name="monthly" min="250" step="250" max="${Math.max(10000, goal.usually / 50)}" value="${goal.usually / 100 || 1000}" aria-label="What if I saved this much every payday">
            <button type="submit" hidden>Make this my plan</button></form>
        <p class="muted">${whole(remaining)} to go.${leftOver !== null && leftOver < goal.usually && (leftOver > 0 ? ` Lately only about ${whole(leftOver)} was left at payday.` : ' Lately nothing was left at payday.')}</p>`;
}

// ---------- Your credit card ----------

/** Add your card, or say again what you owe. */
export function cardSheet({book}) {
    const {card} = book;
    const category = card?.category ?? categoryNames(book).find(name => /credit card|card repay/i.test(name)) ?? 'Credit card';
    const field = (name, label, value, note) => html`<label>${label}<input type="text" inputmode="decimal" name="${name}" value="${forInput(value)}" placeholder="0" required autocomplete="off">${note && html`<span class="line-note">${note}</span>`}</label>`;
    return html`<h1 id="sheet-title">Your credit card</h1><form class="form" data-form="card">
        ${field('owed', 'You owe now (R)', card?.owed, 'The balance in the FNB app. After this your repayments bring it down by themselves. What you buy with the card is not in here, so say it again now and then.')}
        ${field('limit', 'Your limit (R)', card?.limit)}
        <details class="more"><summary>Interest and category</summary><div class="group">
            <label>Interest a year (%)<input type="text" inputmode="decimal" name="rate" value="${card?.ownRate ?? ''}" placeholder="${USUAL_RATE}" autocomplete="off"><span class="line-note">It is on your statement. Empty counts on ${USUAL_RATE}%, the most a bank may ask.</span></label>
            <label>Your repayments go under<input type="text" name="category" value="${category}" list="card-names" maxlength="50" autocomplete="off"></label>
            <datalist id="card-names">${categoryNames(book).map(name => html`<option value="${name}"></option>`)}</datalist></div></details>
        ${effect}<div class="actions"><button type="submit">Save</button></div></form>
        ${card && html`<button type="button" class="link danger" data-do="remove-card">Remove this card</button>`}`;
}

/** When it is paid off, and a slider to see what more or less would do. It changes nothing. */
function paidOffSheet(c) {
    const {book} = c, {card} = book;
    const next = cardAhead(book).find(step => step.pay !== book.pay);
    const most = Math.max(1000, Math.ceil(card.owed / 100000) * 1000);
    return html`<h1 id="sheet-title">When it is paid off</h1>
        <form class="what-if"><p id="finish">${paidOff(c)}</p>
            <input type="range" name="repay" min="250" step="250" max="${most}" value="${(next?.planned || next?.amount || 0) / 100}" aria-label="What if I paid this much every payday"></form>
        <p class="muted">Slide to try another amount. It counts on nothing new being bought with the card.</p>`;
}

/** What it costs to owe it. */
function interestSheet({book}) {
    const {card} = book, steps = cardAhead(book), date = paidOffOn(steps);
    const line = (name, amount) => html`<div class="line"><span class="line-main">${name}</span><span class="line-amount">${amount}</span></div>`;
    return html`<h1 id="sheet-title">Interest${date && ' until it is paid off'}</h1>
        <p class="sheet-amount">${date ? about(sum(steps, step => step.interest)) : html`${about(interestOver(card, card.owed, 30))} a month`}</p>
        <div class="working">${line('Every day now', rand(interestOver(card, card.owed, 1)))}${line('The least FNB asks a month', about(leastOf(card.owed)))}</div>
        <p class="muted">Worked out at ${card.rate}% a year. FNB adds it once a month, so your balance goes up a little then. Until the card is paid off, what you buy with it costs interest from the same day.</p>`;
}

export const importSheet = () => html`<h1 id="sheet-title">Update from FNB</h1>
    <ol class="steps"><li>In FNB online banking, download your transaction history as CSV.</li><li>Choose the file here. The zip is fine as it is.</li></ol>
    <form class="form" data-form="import"><label>Your file (.zip or .csv)<input type="file" name="file" accept=".csv,.zip" required></label>
        <div class="actions"><button type="submit">Add payments</button></div></form>
    <p class="muted">What you typed in makes way for the bank's version. Overlapping dates are fine.</p>`;

export const backupSheet = ({book}) => html`<h1 id="sheet-title">Put a backup back</h1>
    <p>${book.rows.length ? 'Everything in the app now is replaced by what is in the file.' : 'Choose the file you saved from the app on your computer.'}</p>
    <form class="form" data-form="backup"><label>Backup (.json)<input type="file" name="file" accept=".json,application/json" required></label>
        <div class="actions"><button type="submit">Put it back</button></div></form>`;

// ---------- What you have ----------

/** Without a statement: say again what is on your account. */
export const startSheet = ({now}) => html`<h1 id="sheet-title">What is on your account now?</h1>
    <p class="muted">What you added before stays in your spending. From here it counts on from this amount.</p>
    <form class="form" data-form="start"><label>On your account now (R)<input type="text" inputmode="decimal" name="amount" value="${forInput(now.balance + now.added)}" required autocomplete="off"></label>
        <div class="actions"><button type="submit">Save</button></div></form>`;

const eraseSheet = () => html`<h1 id="sheet-title">Delete everything</h1>
    <p>Your payments, budgets, bills, paydays and goal go, on all your devices. Save a backup first if you may want them again.</p>
    <div class="actions"><button type="button" class="quiet danger" data-do="erase">Delete everything</button></div>`;

/** Where the sum starts: what the bank said, or what you said. */
const atStart = ({now, book}) => book.start ? step('You had on ' + shortDay(book.start.date), now.balance, null, 'start')
    : step('At FNB' + (now.statementDate ? ' on ' + shortDay(now.statementDate) : ''), now.balance, 'payments');

/** What is at the bank, and everything you added since. */
function have(c) {
    const {balance, added, statementDate, typed} = c.now;
    return html`<h1 id="sheet-title">You have</h1><p class="sheet-amount">${rand(balance + added)}</p>
        <div class="working">${(statementDate || c.book.start) && atStart(c)}${typed.length > 0 && html`<div class="line"><span class="line-main">Added by you since</span><span class="line-amount">${rand(added)}</span></div>`}</div>
        ${typed.map(row => paymentLine(c, row, shortDay(row.date) + ' \u00b7 ' + (row.category === UNSORTED ? 'To sort' : row.category)))}
        <div class="actions">${c.book.start ? html`<button type="button" class="quiet" data-open="start">My account says something else</button>`
            : html`<button type="button" class="quiet" data-open="import">Update from FNB</button>`}</div>`;
}

// ---------- How the number on Home is worked out ----------

/** A row of the sum. It takes you to what that amount is made of: a page, or another drawer. */
const step = (name, amount, go, open) => html`<button type="button" class="line go" ${open ? html`data-open="${open}"` : html`data-go="${go}"`}><span class="line-main">${name}</span><span class="line-amount">${rand(amount)}</span></button>`;
const total = (name, amount, short = false) => html`<div class="line sum"><span class="line-main">${name}</span><span class="line-amount ${short ? 'over' : ''}">${rand(amount)}</span></div>`;
const at = (page, params) => page + '?' + new URLSearchParams(params);

function working(c, {pay: start}) {
    const {book, now} = c;
    const coming = book.coming.find(other => other.start === start);
    if (coming) return workedAhead(book, coming);
    const pay = book.pays.find(other => other.start === start);
    return html`<h1 id="sheet-title">How this is worked out</h1><div class="working">${pay && pay !== book.pay ? workedBefore(book, pay) : html`
        ${atStart(c)}
        ${now.typed.length > 0 && step('Added by you since', now.added, null, 'have')}
        ${now.toPay.map(bill => step(bill.budget.category + (bill.due ? ', ' + shortDay(bill.due) : ''), -bill.left, at('category', {name: bill.budget.category})))}
        ${now.toPassOn > 0 && step('Received for someone else', -now.toPassOn, 'totals')}
        ${now.setAside > 0 && total('Until payday', now.afterBills)}
        ${now.kept.map(item => step('Kept for ' + item.name.toLowerCase(), -item.left, at('category', {name: item.category, ...(item.members.length > 1 && {together: 'yes'})})))}
        ${total(now.free < 0 ? 'Short' : 'To spend', Math.abs(now.free), now.free < 0)}`}</div>
    ${!pay && now.countedFrom < book.today && html`<p class="muted">Nothing is known after ${day(now.lastKnown, book.today)}, so the days count from there.</p>`}
    ${!pay && now.free < 0 && html`<p>Lower a budget, or leave one out this time.</p><div class="actions"><button type="button" data-go="budget">Open my budgets</button></div>`}`;
}

/** The plan for a payday still to come. Every row opens what it is about. */
function workedAhead(book, pay) {
    const {incomes, bills, everyday, saving, card, left} = planFor(book, pay);
    const row = (type, record, amount, name = nameOf(record)) => html`<button type="button" class="line go" data-open="budget" data-type="${type}" data-id="${record.id}" data-pay="${pay.start}">
        <span class="line-main">${name}</span><span class="line-amount">${rand(amount)}</span></button>`;
    return html`<h1 id="sheet-title">How this is worked out</h1><div class="working">
        ${incomes.map(({record, amount}) => row('income', record, amount))}
        ${bills.filter(bill => !bill.skipped).map(bill => row('budget', bill.budget, -bill.expected, bill.budget.category + (bill.due ? ', ' + shortDay(bill.due) : '')))}
        ${everyday.filter(line => !line.skipped).map(line => row('budget', line.budget, -line.limit))}
        ${card > 0 && html`<button type="button" class="line go" ${toRepay(book, pay)}><span class="line-main">Credit card, the least FNB asks</span><span class="line-amount">${rand(-card)}</span></button>`}
        ${saving.amount > 0 && row('saving', saving.record, -saving.amount)}
        ${total(left < 0 ? 'Too much' : 'Not planned', Math.abs(left), left < 0)}</div>`;
}

/** The plan of an earlier payday next to what came in. */
function workedBefore(book, pay) {
    const {moneyIn, bills, everyday, unbudgeted, saved, unplanned} = budgetsIn(book, pay);
    const to = name => at('category', {name, pay: pay.start});
    return html`${step('Came in', moneyIn, at('income', {pay: pay.start}))}
        ${bills.filter(bill => !bill.skipped).map(bill => step(bill.budget.category, -Math.max(bill.expected, bill.spent), to(bill.budget.category)))}
        ${everyday.filter(line => !line.skipped).map(line => step(line.name + ', the budget', -line.limit, to(line.budget.category)))}
        ${unbudgeted.map(item => step(item.category, -item.spent, to(item.category)))}
        ${saved !== 0 && step(SAVINGS, -saved, to(SAVINGS))}
        ${total(unplanned < 0 ? 'Too much' : 'Not planned', Math.abs(unplanned), unplanned < 0)}`;
}

// ---------- One day on the ruler ----------

function oneDay(c, {date}) {
    const {book, now} = c;
    const rows = book.rows.filter(row => row.date === date);
    const due = now.toPay.filter(bill => bill.due === date || (date === book.today && bill.due && bill.due < date));
    return html`<h1 id="sheet-title">${date === book.pay.end ? 'Payday, ' : ''}${day(date, book.today)}</h1><div class="working">
        ${due.map(bill => step(bill.budget.category + (bill.due < book.today ? ', late' : ' goes off'), bill.left, at('category', {name: bill.budget.category})))}</div>
        ${rows.map(row => paymentLine(c, row, row.category === UNSORTED ? 'To sort' : row.category))}
        ${!due.length && !rows.length && html`<p class="muted">${date > book.today ? 'Nothing planned.' : 'Nothing on this day.'}</p>`}`;
}

export const DRAWERS = {have, working, day: oneDay, entry, payment: paymentSheet, budget: budgetSheet, 'pick-budget': pickBudget, incomes, paydays, goal: goalSheet, finish: finishSheet, card: cardSheet, 'paid-off': paidOffSheet, interest: interestSheet, import: importSheet, backup: backupSheet, start: startSheet, erase: eraseSheet};
