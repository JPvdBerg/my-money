// What slides in when you tap something. Each function returns the inside of the drawer.
// The forms are sent to forms.js.
//
// A drawer is built like a page: its name on top, then blocks, and at the bottom a bar with the
// buttons. What saving would do is in that bar too, so you see it before you press.

import {html} from './html.js';
import {actions, add, amountInput, block, field, fields, fold, foldRow, headline, lead, nothing, notice, openRow, pill, plainRow, small, top, withWord} from './blocks.js';
import {about, forInput, payment, rand, readAmount, shortBy, sum, whole} from './money.js';
import {addDays, day, daysBetween, monthLong, monthOf, shortDay, when} from './dates.js';
import {billsIn, budgetsIn, countsOn, DAYS_FOR_THE_BANK, dailyPlan, everydayIn, everydayLine, firstTime, forecast, goalProgress, goingOff, planFor, recordsOf, timesOf, untilOf, usualSpending} from './engine.js';
import {categoryNames, isIn, isWaitingForPay, lastSalary, makeBook, nextOrder} from './book.js';
import {applied} from './changes.js';
import {budgetsFor, covers, isShared, kindOf, listOf, membersOf, nameOf, plannedLater, thisTime, usualOn} from './plan.js';
import {keptFor} from './warnings.js';
import {FAR, finish, minimumRow, paidOff, paymentLine, toMinimum, toRepay} from './pages.js';
import {askedIn, cardAhead, hasMinimum, interestOver, isRepayment, nextMinimum, plannedOff, USUAL_RATE} from './card.js';
import {containsKeyword, findRule, normalise, same, SAVINGS, shortName, STARTER_BILLS, STARTERS, suggestKeyword, UNSORTED} from './rules.js';

const QUICK_CHOICES = 6;  // the ones you see at once: about two rows on a phone
const FIRST_TO_PICK = 7;

/** The name of the drawer, and in small what it is about. */
const title = (text, about = '') => html`<h1 id="sheet-title">${text}${about && html` <small>${about}</small>`}</h1>`;

const radio = (name, value, label, checked) => html`<label class="chip"><input type="radio" name="${name}" value="${value}" ${checked && html`checked`}><span>${label}</span></label>`;

/** Something to choose, with its question above it. A question that is clear without words is only read out. */
const choose = (question, chips, {quiet = false, more = ''} = {}) => html`<fieldset><legend class="${quiet ? 'hidden' : ''}">${question}</legend><div class="chips">${chips}</div>${more}</fieldset>`;

/** Two or three that exclude each other, side by side. */
const switcher = (question, name, options, chosen, kind = '', off = false) => html`<fieldset class="switcher ${kind}" ${off && html`hidden`}><legend class="hidden">${question}</legend>${options.map(([value, label]) =>
    html`<label><input type="radio" name="${name}" value="${value}" ${value === chosen && html`checked`}><span>${label}</span></label>`)}</fieldset>`;

const textInput = (name, value, extra = '') => html`<input type="text" name="${name}" value="${value}" autocomplete="off" ${extra}>`;
const save = (text = 'Save') => html`<button type="submit">${text}</button>`;
/** A button that does something right away. Red if it takes something away. */
const press = (action, text, data = '', kind = 'quiet') => html`<button type="button" class="${kind}" data-do="${action}" ${data}>${text}</button>`;

/** Your categories as chips. The first are in sight, the rest and a new one are behind More. */
const categoryChips = (question, names, pick, {quiet = false, open = false} = {}) => choose(question, names.slice(0, QUICK_CHOICES).map(pick), {quiet, more: html`
    <details class="more-choices" ${open && html`open`}><summary>More</summary><div class="chips">${names.slice(QUICK_CHOICES).map(pick)}</div>
        ${field('Or a new one', textInput('newCategory', '', html`maxlength="50"`))}</details>`});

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

/** What you pay off on your card between two paydays, with the minimum in it: the line you also see on the Budget tab. */
const repaymentIn = (book, pay) => everydayIn(book, pay).find(line => line.repays);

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
    const amount = old ? Math.abs(old.amount) : bill ? bill.left : data.kind === 'payday' ? expectedPay(book) : repays ? repaymentIn(book, book.pay)?.left || null : null;
    const date = old?.date ?? book.today;
    const yesterday = addDays(book.today, -1);
    const names = choices(book);
    const chosen = kind !== 'out' ? null : sure ?? old?.category;
    const incomes = [...new Set(book.rows.filter(row => row.amount > 0 && ![UNSORTED, SAVINGS].includes(row.category)
        && !same(row.category, salary?.category)).map(row => row.category))].slice(0, 5);
    const pick = name => radio('category', name, name, chosen && same(chosen, name));
    return html`${title(old ? 'Change this payment' : bill ? sure : repays ? 'Paid off on my card' : 'Add a payment')}
        <form class="form entry" data-form="entry">
            ${old && html`<input type="hidden" name="id" value="${old.id}">`}
            ${bill && html`<input type="hidden" name="due" value="${bill.due ?? ''}">`}
            ${switcher('What happened?', 'kind', [['out', 'Spent'], ['in', 'Received'], ['save', 'Saved']], kind, '', sure)}
            ${fields(html`<label class="big-amount"><span class="hidden">Amount in rand</span><span aria-hidden="true">R</span>
                    <input type="text" inputmode="decimal" name="amount" value="${forInput(amount)}" placeholder="0" required ${!bill && html`autofocus`} autocomplete="off" maxlength="12"></label>
                <label class="only-out" ${sure && html`hidden`}><span class="hidden">What was it?</span><input type="text" name="text" value="${sure ?? (old && kind === 'out' ? old.text : '')}" placeholder="What was it?" maxlength="80" autocomplete="off" autocapitalize="sentences" enterkeyhint="done"></label>
                <label class="only-in"><span class="hidden">What was it?</span><input type="text" name="incomeText" value="${old && kind === 'in' ? old.text : ''}" placeholder="What was it? (you can skip this)" maxlength="80" autocomplete="off"></label>`)}
            <div class="block fields only-out" ${sure && html`hidden`}>${categoryChips('Category', names, pick, {open: old && kind === 'out' && names.indexOf(old.category) >= QUICK_CHOICES})}</div>
            ${fields(choose('Where from?', html`
                ${radio('source', 'payday', 'Payday', data.kind === 'payday' || (old && same(old.category, salary?.category ?? 'Income')))}
                ${radio('source', SAVINGS, 'From savings', saving)}
                ${incomes.map(name => radio('source', name, name, old && same(old.category, name)))}
                ${radio('source', '', 'Something else', old && kind === 'in' && old.category === UNSORTED)}`), 'only-in')}
            ${fields(html`<fieldset><legend>When</legend><div class="chips when">
                ${radio('when', book.today, 'Today', date === book.today)}
                ${(earliestEntry(book) ?? '') <= yesterday && radio('when', yesterday, 'Yesterday', date === yesterday)}
                ${radio('when', 'other', 'Another day', date < yesterday)}</div>
                <label class="other-day"><span class="hidden">Which day</span><input type="date" name="date" max="${book.today}" min="${earliestEntry(book) ?? ''}" value="${date}"></label></fieldset>`)}
            ${actions(html`${old && press('remove-entry', 'Delete', html`data-id="${old.id}"`, 'danger')}<button type="submit" data-add>${old ? 'Save' : 'Add'}</button>`)}</form>`;
}

// ---------- What saving would do ----------
//
// The same thing in two ways: text says it in sentences, and rows says it as "this becomes that"
// for the bar at the bottom of the drawer. A part is {says, name, was, is, over}. Without a name
// it can only be said as a sentence.

const effect = parts => ({text: parts.map(part => part.says).filter(Boolean).join(' '), rows: parts.filter(part => part.is || !part.name), over: parts.some(part => part.over)});

/** Says what a payment does, before you save it. changes: what saving it would change. */
export function effectOf({docs, book, now}, changes, row) {
    const after = makeBook(applied(docs, changes), book.today);
    const then = forecast(after);
    const parts = [];
    if (same(row.category, SAVINGS)) {
        const {name, target, saved} = after.goal, of = target ? ' of ' + whole(target) : '';
        parts.push({says: `${name}: ${whole(saved)}${of || ' saved'}.`, name, was: whole(book.goal.saved), is: whole(saved) + of});
    } else if (after.pay.start !== book.pay.start) {
        return effect([{says: `Payday. Everything starts over from ${shortDay(after.pay.start)}, and the money lasts until ${shortDay(after.pay.end)}.`}]);
    }
    const budget = budgetsFor(after, after.pay).find(b => row.amount < 0 && covers(b, row.category));
    if (after.card?.owed < book.card?.owed) {
        const {owed} = after.card;
        parts.push({says: owed ? `Your card: ${about(owed)} to go.` : 'That pays off your card.', name: 'Your card', was: about(book.card.owed), is: owed ? about(owed) + ' to go' : 'Paid off'});
        const [was, is] = [book, after].map(nextMinimum);
        if (was && (!is || is.due !== was.due || is.left < was.left)) {
            const paid = !is || is.due !== was.due;
            parts.push({says: paid ? 'That is the minimum for this month too.' : `Of the minimum, ${about(is.left)} is still open.`, name: 'The minimum', was: about(was.left), is: paid ? 'Paid' : about(is.left)});
        }
    } else if (budget && !budget.fixed) {
        const name = nameOf(budget);
        const line = everydayLine(after, budget, after.pay);
        if (line.byDay && line.begun) {
            const spent = dailyPlan(after, line).list.find(d => d.date === row.date)?.spent ?? 0, when = row.date === book.today ? 'today' : 'that day';
            const is = `${about(spent)} of ${whole(line.aDay)}`;
            parts.push({says: `${name}: ${is} ${when}.`, name: `${name} ${when}`, is, over: spent > line.aDay});
        } else if (!line.skipped && !line.byDay) {
            const over = line.over > 0;
            parts.push(over ? {says: `${name}: ${about(line.over)} over the ${whole(line.limit)}.`, name, is: about(line.over) + ' over', over}
                : {says: `${name}: ${whole(line.left)} of ${whole(line.limit)} left.`, name, is: `${whole(line.left)} of ${whole(line.limit)} left`});
        }
    } else if (budget) {
        const bill = billsIn(after, after.pay).find(b => b.budget.id === budget.id && b.paidOn === row.date), name = budget.category;
        if (bill) parts.push(bill.paid ? {says: `This pays ${name}.`, name, is: 'Paid'} : {says: `${name}: ${about(bill.left)} still to pay.`, name, is: about(bill.left) + ' still to pay'});
    }
    if (then.afterBills !== now.afterBills || then.free !== now.free) {
        parts.push(then.free < 0 ? {...goesTo(now, then), says: `That leaves you ${shortBy(then.free)} short${then.afterBills < 0 ? '' : ' for ' + keptFor(then)}.`, over: row.amount < 0}
            : {says: `Leaves ${whole(then.perDay)} a day until payday.`, name: 'A day until payday', was: now.free < 0 ? 'short' : whole(now.perDay), is: whole(then.perDay)});
    }
    return effect(parts);
}

/** What you can spend, before and after. */
const goesTo = (now, then) => {
    const say = ({free}) => free < 0 ? shortBy(free) + ' short' : whole(free);
    return {name: 'To spend', was: say(now), is: say(then)};
};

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
        .map(budget => ({says: `This replaces the ${whole(usualOn(budget, budget.begins > pay.start ? budget.begins : pay.start))}${budget.perDay ? ' a day' : ''} you had for ${nameOf(budget)}${budget.begins > pay.start ? ' from ' + shortDay(budget.begins) : ''}.`}));
    const [was, is] = [book, after].map(one => one.card?.owed && same(one.card.category, category) ? cardEnds(one) : null);
    return effect([...replaced, ...(is ? onTopOfMinimum(book, after, pay) : []), ...whatItDoes({book, now}, after, pay, category),
        ...(is && is.says !== was?.says ? [{says: `Your card is then ${is.says}.`, name: 'Card paid off', was: was?.short, is: is.short}] : [])]);
}

/** The minimum is in what you pay off on your card, so another amount only changes the rest of it. */
function onTopOfMinimum(book, after, pay) {
    const [was, is] = [repaymentIn(book, pay), repaymentIn(after, after.pay.start === pay.start ? after.pay : after.coming.find(other => other.start === pay.start))];
    if (!is?.least) return [];
    const [before, onTop] = [was, is].map(line => line?.cost > line?.least ? about(line.cost - line.least) : 'Nothing');
    return before === onTop ? [] : [{says: `${about(is.least)} of it is the minimum.`, name: 'On top of the minimum', was: before, is: onTop}];
}

/** When your card is paid off: to use in a sentence, and short. */
function cardEnds(book) {
    const {date} = cardAhead(book);
    if (!date) return {says: 'never paid off', short: 'Never'};
    const soon = daysBetween(book.today, date) < FAR;
    return {says: 'paid off ' + (soon ? 'on ' + day(date, book.today) : 'in ' + monthLong(monthOf(date))), short: soon ? shortDay(date) : monthLong(monthOf(date))};
}

/** The same while you fill in your card. */
export function effectOfCard({docs, book}, changes) {
    const after = makeBook(applied(docs, changes), book.today);
    if (!after.card.owed) return effect([]);
    const {says, short} = cardEnds(after);
    return effect([{says: `With what you plan now it is ${says}.`, name: 'Paid off with your plan', is: short}]);
}

/** @return the parts, see effect() */
function whatItDoes({book, now}, after, pay, category) {
    if (pay.start !== book.pay.start) {
        const [was, is] = [planFor(book, pay).left, planFor(after, after.coming.find(other => other.start === pay.start)).left];
        if (was === is) return [];
        const say = left => left < 0 ? shortBy(left) + ' too much' : whole(left) + ' not planned';
        return [{says: `That makes the plan from ${shortDay(pay.start)} ${say(is)}. It is ${say(was)} now.`, name: 'Plan from ' + shortDay(pay.start),
            was: was < 0 === is < 0 ? (was < 0 ? shortBy(was) : whole(was)) : say(was), is: say(is), over: is < 0}];
    }
    const lineOf = book => budgetsIn(book, book.pay).everyday.find(line => covers(line.budget, category) && !line.skipped);
    const [before, line] = [lineOf(book), lineOf(after)];
    const then = forecast(after);
    if (then.free === now.free && before?.limit === line?.limit) return [];
    const parts = [], until = book.pay.known ? shortDay(book.pay.end) : 'payday';
    if (line?.over) parts.push({says: `You already spent ${about(line.spent)}, so this is ${about(line.over)} over.`, name: 'Spent already', is: `${about(line.spent)}, ${about(line.over)} over`, over: true});
    else if (line?.left || before?.left) parts.push({says: `${line.spent > 0 ? `You ${line.repays ? 'paid' : 'spent'} ${about(line.spent)} of it. The other ` : ''}${whole(line.left)} is set aside until ${until}.`, name: 'Kept until ' + until, was: before && !before.over ? whole(before.left) : '', is: whole(line.left)});
    const say = ({free}) => free < 0 ? shortBy(free) + ' short' : whole(free) + ' to spend';
    if (!isWaitingForPay(book)) parts.push(then.free === now.free ? {says: 'What you have left stays the same.', name: 'To spend', is: 'Stays the same'}
        : {...goesTo(now, then), says: `You go from ${say(now)} to ${say(then)}.`, over: then.free < 0 && then.free < now.free});
    return parts;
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
    return html`${title(shortName(row.text))}
        ${top(html`${headline(payment(row.amount))}${lead(html`${day(row.date, book.today)}${row.byHand && ', sorted by you'}<br><span class="raw">${row.text}</span>`)}`)}
        <form class="form" data-form="categorise"><input type="hidden" name="id" value="${row.id}">
            ${fields(categoryChips('Put it under', names, pick))}
            <div class="block" data-then ${!row.byHand && html`hidden`}>
                <h2>Do the same for others?</h2><p class="intro">Now and later.</p>
                <fieldset><legend class="hidden">Do the same for others?</legend>
                    ${[['any', 'All that look like this'], ['similar', 'Only around this amount'], ['one', 'Only this one']].map(([value, label]) => html`
                        <label class="choice"><input type="radio" name="scope" value="${value}" ${value === (amountVaries(book, row) ? 'any' : 'similar') && html`checked`}>
                            <span>${label}</span></label>`)}</fieldset>
                <div data-preview></div>
                ${foldRow('What counts as alike', '', html`<div class="fields">
                    ${field('Words in the bank\u2019s description', textInput('keyword', suggestKeyword(row.text)))}
                    ${field('Around this amount means within (%)', html`<input type="number" name="margin" value="7.5" min="0" max="50" step="0.5">`)}</div>`)}</div>
            ${actions(html`${row.byHand && press('let-rules-decide', 'Let my rules decide', html`data-id="${row.id}"`)}<button type="submit" data-then ${!row.byHand && html`hidden`}>Save</button>`)}</form>`;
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
    const parts = pay => type === 'budget' && isRepayment(book, record ?? {category}) && madeOf(book, pay);
    if (!record) {
        const ahead = type === 'budget' && category && plannedLater(book.budgets, category, wanted);
        return html`${title(heading, parts(wanted) ? untilOf(book, wanted) : category && (kind === 'bill' ? 'new bill' : 'new budget'))}${parts(wanted)}
            ${ahead && notice(`You planned ${whole(usualOn(ahead, ahead.begins))}${ahead.perDay ? ' a day' : ''}${isShared(ahead) ? ' for ' + nameOf(ahead) : ''} from ${shortDay(ahead.begins)}. Save it here and it starts ${wanted === book.pay ? 'now' : 'on ' + shortDay(wanted.start)}. It stays one budget.`)}
            ${fromThenOn(book, {type, pay: wanted, due: null, ahead}, ahead ? kindOf(ahead) : kind, category)}`;
    }
    if (record.ends === from && from) return html`${title(heading)}${notice(`This stops from ${shortDay(from)}.`)}
        ${actions(press('undo-from', 'Keep it', html`data-type="${type}" data-id="${id}" data-pay="${from}"`, ''))}`;

    const times = timesOf(book, type, record);
    const time = times.find(other => other.key === key) ?? times.find(other => other.pay.start === from) ?? (from ? null : firstTime(book, type, record));
    if (!time) return html`${title(heading)}${parts(wanted)}${fromThenOn(book, {type, record, pay: wanted, due: null}, kindOf(record))}`;
    // Open where the number you see comes from, or you would change one that does nothing now.
    const once = scope ? scope === 'once' : thisTime(record, time.pay, time.due).any;
    const fixed = from && !scope; // you came from that payday, so there is nothing to choose
    return html`${title(heading, (fixed || times.length === 1) && time.label)}${parts(time.pay)}
        ${!fixed && times.length > 1 && fields(choose('When', times.map(other => radio('time', other.key, start(other.label), other.key === time.key)), {quiet: true}))}
        ${switcher('For how long?', 'scope', [['once', 'Just this time'], ['on', time.pay === book.pay ? 'From now on' : 'From ' + shortDay(time.pay.start) + ' on']], once ? 'once' : 'on', 'scope')}
        <div class="scope-once">${justOnce(book, time)}</div>
        <div class="scope-on">${fromThenOn(book, time, kindOf(record))}</div>`;
}

/** What goes off your card in one stretch, and what that is made of. You change it right under this. */
function madeOf(book, pay) {
    const line = repaymentIn(book, pay);
    return line?.least > 0 && sums(html`${line.asked.map(bill => minimumRow(pay, bill, bill.expected))}
        ${plainRow('On top of it', about(line.cost - line.least))}${plainRow('Together', about(line.cost), 'sum')}`);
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
    const row = (name, amount, more) => openRow(html`data-open="budget" ${more}`, name, '', amount);
    const taken = all.filter(item => planned(item.name));
    const free = all.filter(item => !planned(item.name)).map(item => {
        const ahead = plannedLater(book.budgets, item.name, pay);
        return row(item.name, ahead ? small('from ' + shortDay(ahead.begins)) : cost(item) ? about(cost(item)) : '', html`data-category="${item.name}" data-kind="${kind}" data-pay="${pay.start}"`);
    });
    const another = pill(html`data-open="budget" data-category="" data-kind="${kind}" data-pay="${pay.start}"`, isBill ? 'New bill' : 'New category');
    return html`${title(isBill ? 'Which bill?' : 'A budget for what?')}
        ${block(fold(free, FIRST_TO_PICK), 'Your categories', another, all.some(cost) && (bySpent ? `With what you spent since ${shortDay(pay.start)}.` : 'With what you usually spend in a month.'))}
        ${taken.length > 0 && block(foldRow('Already in your plan', small(taken.length), taken.map(({name}) => {
            const budget = planned(name);
            return row(name, html`${whole(usualOn(budget, pay.start))}${(budget.perDay || isShared(budget)) && html` ${small([budget.perDay && 'a day', isShared(budget) && 'shared'].filter(Boolean).join(', '))}`}`, html`data-id="${budget.id}" data-pay="${pay.start}"`);
        })))}`;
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
    return names.length > 0 && foldRow(shared.length ? 'Shared with ' + listOf(shared) : 'Share it with another category', '', html`<div class="fields">
        <input type="hidden" name="sharing" value="yes">
        ${choose('Share it with', names.slice(0, first).map(chip), {quiet: true, more: names.length > first && html`<details class="more-choices"><summary>More</summary><div class="chips">${names.slice(first).map(chip)}</div></details>`})}
        ${notice(html`<span data-share aria-live="polite"></span>`)}</div>`, '', 'not-bill');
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

function justOnce(book, time) {
    const {type, record, pay, due, key} = time;
    const {once, usual, from, skip, any} = thisTime(record, pay, due);
    const kind = kindOf(record);
    const aDay = kind === 'daily' ? ' a day' : '';
    const guess = countsOn(book, time);
    const asked = type === 'budget' && hasMinimum(book, record, pay);
    const note = [once !== null ? `Usually ${whole(usual)}${aDay}.` : guess !== usual && `That is what it was the last time. Your plan says ${whole(usual)}.`, asked && 'The minimum is in it.'].filter(Boolean).join(' ');
    return html`<form class="form" data-form="once">${hidden({type, id: record.id, key})}
        ${fields(html`${choose('Does it count?', html`${radio('use', 'yes', asked ? 'This much' : 'It counts', !skip)}${radio('use', 'no', asked ? 'Only the minimum' : 'Leave it out', skip)}`, {quiet: true})}
            ${field(`Amount${aDay} (R)`, amountInput('amount', forInput(once ?? guess)), note, 'only-used')}
            ${type === 'budget' && kind !== 'bill' && !asked && field('Starts on', html`<input type="date" name="from" min="${pay.start}" max="${addDays(pay.end, -1)}" value="${from ?? pay.start}">`, 'Spending before this day does not count.', 'only-used')}`)}
        ${actions(html`${any && press('as-usual', 'Back to usual', html`data-type="${type}" data-id="${record.id}" data-key="${key}"`)}${save()}`)}</form>`;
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
    const nameBox = !record && name ? hidden({category: name})
        : field(type === 'budget' && record ? 'Category' : 'What is it?', textInput('category', name, html`required maxlength="50"`), type === 'budget' && !record && 'A new category, to choose when you add a payment.');
    const isBill = kind === 'bill', forCard = type === 'budget' && isRepayment(book, record ?? ahead ?? {category: name});
    const guess = isBill && record ? countsOn(book, {record, pay, due}) : null;
    const last = isBill && !record && book.rows.find(row => row.amount < 0 && same(row.category, name));
    const note = before && before !== amount ? whole(before) + ' before that.'
        : type === 'income' ? record?.last && `${rand(record.last.amount)} came in on ${shortDay(record.last.date)}.`
        : forCard ? hasMinimum(book, {category: name}, pay) && 'The minimum is in it.'
        : isBill ? guess !== null && guess !== amount ? `It was ${about(guess)} the last time, so the app counts on that.` : last && `It was ${about(-last.amount)} on ${shortDay(last.date)}.`
        : !isShared(record ?? ahead ?? {category: name}) && [spent > 0 && `You spent ${about(spent)} since ${shortDay(pay.start)}.`, usual !== null && `Usually about ${about(usual)} a month.`].filter(Boolean).join(' ');
    const amountBox = field('Amount (R)', amountInput('amount', forInput(amount), 'required'), note);
    // Someone who taps Add a bill does not have to say again that it is one.
    const kindBox = type === 'budget' && (isBill && !record ? hidden({kind}) : choose('Kind', html`
        ${radio('kind', 'everyday', 'Per payday', kind === 'everyday')}
        ${radio('kind', 'daily', 'Per day', kind === 'daily')}
        ${radio('kind', 'bill', 'Bill', isBill)}`));
    const dayBox = type === 'budget' && field('Day of the month it goes off', html`<input type="number" name="dueDay" min="1" max="31" inputmode="numeric" value="${(record ?? ahead)?.dueDay ?? ''}">`,
        'Empty means right after payday.' + (seen.length ? ` Last seen ${seen.map(shortDay).join(', ')}.` : ''), 'only-bill');
    const small = type === 'budget' && field('Don\u2019t count single buys under (R)', amountInput('ignoreUnder', forInput((record ?? ahead)?.ignoreUnder)), '', 'only-everyday');
    const share = type === 'budget' && shareBox(book, record ?? ahead, name, pay, record?.id);
    const howLong = (!record || record.only) && choose('For how long?', html`
        ${radio('only', 'no', now ? 'Every payday' : 'From ' + shortDay(pay.start) + ' on', !record?.only)}
        ${radio('only', 'yes', now && pay.known ? 'Only until ' + shortDay(pay.end) : now ? 'Only this payday' : 'Only ' + stretch(pay), record?.only)}`);
    const what = type === 'income' ? 'Name' : isBill ? 'Name, kind and day' : 'Name, kind and small buys';
    const more = (name, boxes, kind = '') => foldRow(name, '', html`<div class="fields">${boxes}</div>`, '', kind);
    const stop = record && type !== 'saving' && (record.later?.[pay.start] !== undefined && !now
        ? press('undo-from', 'Undo this change', html`data-type="${type}" data-id="${record.id}" data-pay="${pay.start}"`)
        : press('stop', now || record.only ? 'Delete' : 'Stop from ' + shortDay(pay.start), html`data-type="${type}" data-id="${record.id}" data-pay="${pay.start}"`, 'danger'));
    return html`<form class="form" data-form="budget">${hidden({type, id: record?.id, pay: pay.start, due})}
        ${type === 'saving' ? fields(amountBox) : forCard ? fields(html`${hidden({category: name, kind: isBill ? 'everyday' : kind})}${amountBox}${howLong}`) : record ? html`${fields(html`${amountBox}${howLong}`)}<div class="block">${share}${more(what, html`${nameBox}${kindBox}${dayBox}${small}`)}</div>`
            : html`${fields(html`${nameBox}${amountBox}${kindBox}${dayBox}${howLong}`)}${type === 'budget' && html`<div class="block not-bill">${share}${more('Small buys', small, 'only-everyday')}</div>`}`}
        ${actions(html`${stop}${save()}`)}</form>`;
}

/** Pick which one should be different, for the button under Changes. It says what you will see there. */
const pickBudget = ({book}) => html`${title('What will be different?')}
    ${block(['income', 'budget', 'saving'].flatMap(type => recordsOf(book, type).map(record => {
        const time = firstTime(book, type, record);
        if (!time) return '';
        const {once, skip} = thisTime(record, time.pay, time.due);
        const amount = about(once ?? countsOn(book, time));
        return openRow(html`data-open="budget" data-type="${type}" data-id="${record.id}" data-scope="once"`, nameOf(record), '', skip ? small('Left out') : record.perDay ? withWord(amount, 'a day') : amount);
    })))}`;

/** Everything you expect to come in. */
const incomes = ({book}) => {
    const next = book.coming[0] ?? book.pay;
    return html`${title('Income')}
        ${block(book.incomes.length ? book.incomes.map(record => openRow(html`data-open="budget" data-type="income" data-id="${record.id}" data-pay="${next.start}"`, record.category, '', whole(thisTime(record, next).amount)))
            : nothing('Nothing yet.'), 'What comes in', add(html`data-open="budget" data-type="income" data-pay="${next.start}"`, 'income'), book.coming.length ? 'What you expect on ' + day(next.start, book.today) + '.' : 'What you expect every payday.')}`;
};

// ---------- Paydays, goal, files ----------

export function paydays({book}) {
    const {today} = book;
    const coming = book.paydays.filter(date => date > today);
    const past = book.paydays.filter(date => date <= today).reverse();
    const box = (content, was = '') => html`<form data-form="payday" class="inline">${was && hidden({was})}${content}</form>`;
    const line = date => foldRow(day(date, today), small(date === book.pay.start ? 'started this stretch' : when(date, today)), box(html`<input type="date" name="date" value="${date}" required aria-label="Move to">
        <button type="submit">Move</button>${press('remove-payday', 'Remove', html`data-date="${date}"`, 'danger')}`, date));
    return html`${title('Your paydays')}
        ${block(box(html`<input type="date" name="date" required min="${addDays(today, 1)}" aria-label="New payday"><button type="submit">Add</button>`), 'Add a payday', '', 'Your budgets and bills start over on it.')}
        ${block(coming.length ? coming.map(line) : nothing('None yet.'), 'To come')}
        ${past.length > 0 && block(foldRow('Earlier', small(past.length), past.map(line)))}`;
}

export function goalSheet({book}) {
    const {goal} = book;
    const amount = value => value ? forInput(value) : '';
    return html`${title('Your goal')}<form class="form" data-form="goal">
        ${fields(html`${field('What is it for?', textInput('name', goal.name, html`maxlength="60" required`))}
            ${field('Target (R)', amountInput('target', amount(goal.target)))}
            ${!goal.target && field('I plan to save every payday (R)', amountInput('monthly', amount(goal.usually)))}
            ${field('Saved so far (R)', amountInput('saved', amount(goal.saved)), 'After this it follows what you add as Saved, and transfers with "Savings" in the name.')}`)}
        ${actions(save())}</form>`;
}

/** When you get there, and a slider to see what more or less would do. */
export function finishSheet(c) {
    const {book} = c, {goal} = book;
    const {remaining} = goalProgress(goal);
    const {leftOver} = usualSpending(book);
    return html`${title('When you get there')}
        <form class="form what-if" data-form="what-if">
            ${top(html`<p class="lead" id="finish">${finish(c, goal.usually)}</p>
                <input type="range" name="monthly" min="250" step="250" max="${Math.max(10000, goal.usually / 50)}" value="${goal.usually / 100 || 1000}" aria-label="What if I saved this much every payday">`)}
            ${notice(`${whole(remaining)} to go.${leftOver !== null && leftOver < goal.usually ? (leftOver > 0 ? ` Lately only about ${whole(leftOver)} was left at payday.` : ' Lately nothing was left at payday.') : ''}`)}
            ${actions(html`<button type="submit" hidden>Make this my plan</button>`)}</form>`;
}

// ---------- Your credit card ----------

/** Add your card, or say again what you owe. What it says about your statement is the newest one the app knows. */
export function cardSheet({book}) {
    const {card} = book, last = card?.statementDay ? card.bills.at(-1) : null;
    const dayBox = (name, value, max = '') => html`<input type="date" name="${name}" value="${value ?? ''}" ${max && html`max="${max}"`}>`;
    const category = card?.category ?? categoryNames(book).find(name => /credit card|card repay/i.test(name)) ?? 'Credit card';
    return html`${title('Your credit card')}<form class="form" data-form="card">
        ${fields(html`${field('You owe now (R)', amountInput('owed', forInput(card?.owed), 'required'), 'The balance in the FNB app.')}
            ${field('Your limit (R)', amountInput('limit', forInput(card?.limit), 'required'))}`)}
        ${notice('Your repayments bring it down by themselves. What you buy with the card does not, so fill in the balance again now and then.')}
        ${fields(html`${field('Statement date', dayBox('made', last?.made, book.today))}
            ${field('Minimum payment (R)', amountInput('least', last?.stated ? forInput(last.least) : ''), last && !last.stated ? `The app counts on ${about(last.least)}. Your statement knows it better.` : '')}
            ${field('Pay it before', dayBox('due', last?.due))}`, '', 'On your last statement', 'With these the app knows what FNB asks, and on which day.')}
        ${block(foldRow('Interest and category', '', html`<div class="fields">
            ${field('Interest a year (%)', html`<input type="text" inputmode="decimal" name="rate" value="${card?.ownRate ?? ''}" placeholder="${USUAL_RATE}" autocomplete="off">`, `It is on your statement. Empty counts on ${USUAL_RATE}%, the most a bank may ask.`)}
            ${field('Your repayments go under', textInput('category', category, html`list="card-names" maxlength="50"`))}
            <datalist id="card-names">${categoryNames(book).map(name => html`<option value="${name}"></option>`)}</datalist></div>`))}
        ${actions(html`${card && press('remove-card', 'Remove card', '', 'danger')}${save()}`)}</form>`;
}

/** When it is paid off, and a slider to see what more or less would do. It changes nothing. */
function paidOffSheet(c) {
    const {book} = c, {card} = book;
    const next = cardAhead(book).steps.find(step => step.pay !== book.pay);
    const most = Math.max(1000, Math.ceil(card.owed / 100000) * 1000);
    return html`${title('When it is paid off')}
        <form class="form what-if">${top(html`<p class="lead" id="finish">${paidOff(c)}</p>
            <input type="range" name="repay" min="250" step="250" max="${most}" value="${(next?.planned || next?.amount || 0) / 100}" aria-label="What if I paid this much every payday">`)}</form>
        ${notice('Slide to try another amount. It counts on nothing new being bought with the card.')}`;
}

/** What it costs to owe it. */
function interestSheet({book}) {
    const {card} = book, {date, interest, bills} = cardAhead(book), next = bills.find(bill => bill.made > book.today);
    return html`${title('Interest', date && 'until it is paid off')}
        ${top(date ? headline(about(interest)) : headline(about(interestOver(card, card.owed, 30)), 'a month'))}
        ${block(html`${plainRow('Every day now', rand(interestOver(card, card.owed, 1)))}${next?.due && plainRow('Added on ' + shortDay(next.made), about(next.interest))}`)}
        ${notice(`Worked out at ${card.rate}% a year. FNB adds it once a month, on your statement, and then the app adds it too. Until the card is paid off, what you buy with it costs interest from the same day.`)}`;
}

/** What you have to pay at least, where that comes from, and what you already paid of it. */
function minimumSheet({book}, {pay: start, due}) {
    const pay = [...book.pays, ...book.coming].find(other => other.start === start), {today} = book;
    const bill = askedIn(book, pay).find(other => (other.due ?? '') === due);
    const {made, stated, closing, least} = bill.statement, before = least - bill.left;
    const mayFillIn = !stated && (!bill.due || made <= today);
    return html`${title('Card minimum')}
        ${top(html`${headline(about(bill.paid ? bill.spent : bill.left), bill.paid ? 'paid' : pay.end <= today ? 'not paid' : 'to pay')}
            ${lead(bill.paid ? 'Paid on ' + day(bill.paidOn, today) : bill.due ? `Due ${day(bill.due, today)}, ${when(bill.due, today)}` : 'At your payday')}`)}
        ${sums(html`${stated ? plainRow('On your statement of ' + shortDay(made), about(least))
                : html`${plainRow(`You ${made > today ? 'will owe' : 'owed'} on ${shortDay(made)}`, about(closing))}${plainRow('FNB asks 5% of that', about(least))}`}
            ${before > 0 && !bill.paid && html`${plainRow(made > today || bill.spent < before ? 'Paid before that payday' : 'Paid since', about(-before))}${plainRow('Still to pay', about(bill.left), 'sum')}`}`)}
        ${!bill.paid && notice(`What you pay ${bill.due ? 'after that statement' : 'off'} counts towards it. What is still open on the day, FNB takes from your account by itself.`)}
        ${mayFillIn && notice(bill.due ? 'Your statement says the real amount.' : 'Fill in your statement, and it gets its real day.', false, pill(html`data-open="card"`, 'Fill in'))}
        ${!bill.paid && pay.end > today && actions(pay === book.pay ? html`<button type="button" data-open="entry" data-kind="card">I paid some</button>`
            : html`<button type="button" class="quiet" ${toRepay(book, pay)}>${plannedOff(book, pay) ? 'Change what I pay off' : 'Plan to pay off more'}</button>`)}`;
}

const fileInput = accept => html`<input type="file" name="file" accept="${accept}" required>`;

export const importSheet = () => html`${title('Update from FNB')}
    <form class="form" data-form="import">
        ${fields(html`<ol class="steps"><li>In FNB online banking, download your transaction history as CSV.</li><li>Choose the file here. The zip is fine as it is.</li></ol>
            ${field('Your file (.zip or .csv)', fileInput('.csv,.zip'))}`)}
        ${notice('What you typed in makes way for the bank\u2019s version. Overlapping dates are fine.')}
        ${actions(save('Add payments'))}</form>`;

export const backupSheet = ({book}) => html`${title('Put a backup back')}
    <form class="form" data-form="backup">
        ${book.rows.length ? notice('Everything in the app now is replaced by what is in the file.', true) : notice('Choose the file you saved from the app on your computer.')}
        ${fields(field('Backup (.json)', fileInput('.json,application/json')))}
        ${actions(save('Put it back'))}</form>`;

/** A rule of your own: these words in the bank's description mean this category. */
const ruleSheet = ({book}) => html`${title('Add a rule')}
    <form class="form" data-form="rule">
        ${fields(html`${field('Words to look for', textInput('keyword', '', html`placeholder="like UBER EATS" required maxlength="80"`))}
            ${field('Category', textInput('category', '', html`placeholder="like Food" list="names" required maxlength="50"`))}
            <datalist id="names">${categoryNames(book).map(name => html`<option value="${name}"></option>`)}</datalist>`)}
        ${actions(save('Add'))}</form>`;

// ---------- What you have ----------

/** Without a statement: say again what is on your account. */
export const startSheet = ({now}) => html`${title('What is on your account now?')}
    <form class="form" data-form="start">
        ${fields(field('On your account now (R)', amountInput('amount', forInput(now.balance + now.added), 'required'), 'From here it counts on from this amount.'))}
        ${notice('What you added before stays in your spending.')}
        ${actions(save())}</form>`;

const eraseSheet = () => html`${title('Delete everything')}
    ${notice('Your payments, budgets, bills, paydays and goal go, on all your devices. Save a backup first if you may want them again.', true)}
    ${actions(press('erase', 'Delete everything', '', 'danger'))}`;

/** Where the sum starts: what the bank said, or what you said. */
const atStart = ({now, book}) => book.start ? step('You had on ' + shortDay(book.start.date), now.balance, null, 'start')
    : step('At FNB' + (now.statementDate ? ' on ' + shortDay(now.statementDate) : ''), now.balance, 'payments');

/** What is at the bank, and everything you added since. */
function have(c) {
    const {balance, added, statementDate, typed} = c.now;
    return html`${title('You have')}
        ${top(headline(rand(balance + added)))}
        ${sums(html`${(statementDate || c.book.start) && atStart(c)}${typed.length > 0 && plainRow('Added by you since', rand(added))}`)}
        ${typed.length > 0 && block(typed.map(row => paymentLine(c, row, shortDay(row.date) + ' \u00b7 ' + (row.category === UNSORTED ? 'To sort' : row.category))), 'Added by you')}
        ${actions(c.book.start ? html`<button type="button" class="quiet" data-open="start">My account says something else</button>`
            : html`<button type="button" class="quiet" data-open="import">Update from FNB</button>`)}`;
}

// ---------- How the number on Home is worked out ----------

/** A row of the sum. It takes you to what that amount is made of: a page, or another drawer. */
const step = (name, amount, go, open) => openLine(name, amount, open ? html`data-open="${open}"` : html`data-go="${go}"`);
const openLine = (name, amount, to) => html`<button type="button" class="line go" ${to}><span class="line-main">${name}</span><span class="line-amount">${rand(amount)}</span></button>`;
const total = (name, amount, short = false) => plainRow(name, html`<span class="${short ? 'over' : ''}">${rand(amount)}</span>`, 'sum');
const sums = rows => html`<section class="block working">${rows}</section>`;
const at = (page, params) => page + '?' + new URLSearchParams(params);

function working(c, {pay: start}) {
    const {book, now} = c;
    const coming = book.coming.find(other => other.start === start);
    if (coming) return workedAhead(book, coming);
    const pay = book.pays.find(other => other.start === start);
    if (pay && pay !== book.pay) return html`${title('How this is worked out')}${sums(workedBefore(book, pay))}`;
    return html`${title('How this is worked out')}
        ${sums(html`${atStart(c)}
            ${now.typed.length > 0 && step('Added by you since', now.added, null, 'have')}
            ${now.toPay.map(bill => step(bill.budget.category + (bill.due ? ', ' + shortDay(bill.due) : ''), -bill.left, at('category', {name: bill.budget.category})))}
            ${now.toPassOn > 0 && step('Received for someone else', -now.toPassOn, 'totals')}
            ${now.setAside > 0 && total('Until payday', now.afterBills)}
            ${now.kept.map(item => step('Kept for ' + item.name.toLowerCase(), -item.left, at('category', {name: item.category, ...(item.members.length > 1 && {together: 'yes'})})))}
            ${total(now.free < 0 ? 'Short' : 'To spend', Math.abs(now.free), now.free < 0)}`)}
        ${!pay && now.countedFrom < book.today && notice(`Nothing is known after ${day(now.lastKnown, book.today)}, so the days count from there.`)}
        ${!pay && now.free < 0 && html`${notice('Lower a budget, or leave one out this time.')}${actions(html`<button type="button" data-go="budget">Open my budgets</button>`)}`}`;
}

/** The plan for a payday still to come. Every row opens what it is about. */
function workedAhead(book, pay) {
    const {incomes, bills, everyday, saving, left} = planFor(book, pay);
    const row = (type, record, amount, name = nameOf(record), open = html`data-open="budget" data-type="${type}" data-id="${record.id}" data-pay="${pay.start}"`) => html`<button type="button" class="line go" ${open}>
        <span class="line-main">${name}</span><span class="line-amount">${rand(amount)}</span></button>`;
    return html`${title('How this is worked out')}${sums(html`
        ${incomes.map(({record, amount}) => row('income', record, amount))}
        ${bills.filter(bill => !bill.skipped).map(bill => row('budget', bill.budget, -bill.expected, bill.budget.category + (bill.due ? ', ' + shortDay(bill.due) : '')))}
        ${everyday.filter(line => !line.skipped).map(line => row('budget', line.budget, -line.limit, line.name, line.repays ? toRepay(book, pay) : undefined))}
        ${saving.amount > 0 && row('saving', saving.record, -saving.amount)}
        ${total(left < 0 ? 'Too much' : 'Not planned', Math.abs(left), left < 0)}`)}`;
}

/** The plan of an earlier payday next to what came in. */
function workedBefore(book, pay) {
    const {moneyIn, bills, everyday, unbudgeted, saved, unplanned} = budgetsIn(book, pay);
    const to = name => at('category', {name, pay: pay.start});
    return html`${step('Came in', moneyIn, at('income', {pay: pay.start}))}
        ${bills.filter(bill => !bill.skipped && bill.cost > 0).map(bill => step(bill.budget.category, -bill.cost, to(bill.budget.category)))}
        ${everyday.filter(line => !line.skipped).map(line => step(line.name + (line.repays ? '' : ', the budget'), -line.cost, to(line.budget.category)))}
        ${unbudgeted.map(item => step(item.category, -item.spent, to(item.category)))}
        ${saved !== 0 && step(SAVINGS, -saved, to(SAVINGS))}
        ${total(unplanned < 0 ? 'Too much' : 'Not planned', Math.abs(unplanned), unplanned < 0)}`;
}

// ---------- One day on the ruler ----------

function oneDay(c, {date}) {
    const {book, now} = c;
    const rows = book.rows.filter(row => row.date === date);
    const due = goingOff(book, now, date);
    return html`${title(day(date, book.today), date === book.pay.end && 'payday')}
        ${sums(due.map(bill => openLine(bill.name + (bill.due < book.today ? ', late' : ' goes off'), bill.left, bill.budget ? html`data-go="${at('category', {name: bill.budget.category})}"` : toMinimum(book.pay, bill))))}
        ${block(rows.map(row => paymentLine(c, row, row.category === UNSORTED ? 'To sort' : row.category)))}
        ${!due.length && !rows.length && block(nothing(date > book.today ? 'Nothing planned.' : 'Nothing on this day.'))}`;
}

export const DRAWERS = {have, working, day: oneDay, entry, payment: paymentSheet, budget: budgetSheet, 'pick-budget': pickBudget, incomes, paydays, goal: goalSheet, finish: finishSheet, card: cardSheet, 'paid-off': paidOffSheet, interest: interestSheet, minimum: minimumSheet, import: importSheet, backup: backupSheet, rule: ruleSheet, start: startSheet, erase: eraseSheet};
