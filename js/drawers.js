// What slides in when you tap something. Each function returns the inside of the drawer.
// The forms are sent to forms.js.

import {html} from './html.js';
import {forInput, payment, rand, shortBy, whole} from './money.js';
import {addDays, day, monthName, shortDay, when} from './dates.js';
import {billsIn, budgetsIn, DAYS_FOR_THE_BANK, dailyPlan, everydayLine, forecast, isSkipped, onceIn, usualSpending} from './engine.js';
import {categoryNames, lastSalary, makeBook, nextOrder} from './book.js';
import {applied} from './changes.js';
import {keptFor} from './warnings.js';
import {paymentLine} from './pages.js';
import {containsKeyword, findRule, normalise, same, SAVINGS, shortName, suggestKeyword, UNSORTED} from './rules.js';

const QUICK_CHOICES = 6;

const radio = (name, value, label, checked, extra = '') => html`<label class="chip"><input type="radio" name="${name}" value="${value}" ${checked && html`checked`} ${extra}><span>${label}</span></label>`;

// ---------- Add a payment ----------

/** The first date you can still add something for. Before that, the statement is complete. */
export const earliestEntry = book => {
    const last = book.rows.find(row => !row.typed)?.date;
    return last ? addDays(last, -DAYS_FOR_THE_BANK) : null;
};

/** Categories to tap: budgets first, then what you buy most. */
function choices(book) {
    const weight = new Map();
    const add = (category, amount) => weight.set(category, (weight.get(category) ?? 0) + amount);
    for (const row of book.rows) {
        // In a shop, and not a debit order.
        if (row.amount < 0 && (row.typed || normalise(row.text).startsWith('PURCH '))) add(row.category, 1);
    }
    book.budgets.filter(b => !b.fixed).forEach(b => add(b.category, 1000));
    return categoryNames(book).filter(name => !same(name, SAVINGS)).sort((a, b) => (weight.get(b) ?? 0) - (weight.get(a) ?? 0));
}

/**
 * Made to be quick at the till: amount, what it was, done.
 * @param data {id} to change one, {bill, due} to pay a bill, or {kind} for a new one: out, in,
 *        payday or save
 */
export function entry({book, now}, data) {
    const bill = data.bill && now.toPay.find(b => b.budget.id === data.bill && (b.due ?? '') === data.due);
    const old = data.id ? book.rows.find(row => row.id === data.id) : null;
    const saving = old && same(old.category, SAVINGS);
    const kind = old ? (saving && old.amount < 0 ? 'save' : old.amount > 0 ? 'in' : 'out') : data.kind === 'payday' ? 'in' : data.kind ?? 'out';
    const salary = lastSalary(book);
    const amount = old ? Math.abs(old.amount) : bill ? bill.left : data.kind === 'payday' ? salary?.amount : null;
    const date = old?.date ?? book.today;
    const yesterday = addDays(book.today, -1);
    const names = choices(book);
    const chosen = kind !== 'out' ? null : bill ? bill.budget.category : old?.category;
    const incomes = [...new Set(book.rows.filter(row => row.amount > 0 && ![UNSORTED, SAVINGS].includes(row.category)
        && !same(row.category, salary?.category)).map(row => row.category))].slice(0, 5);
    const pick = name => radio('category', name, name, chosen && same(chosen, name));
    return html`<h1 id="sheet-title">${old ? 'Change this payment' : bill ? bill.budget.category : 'Add a payment'}</h1>
        <form class="form entry" data-form="entry">
            ${old && html`<input type="hidden" name="id" value="${old.id}">`}
            ${bill && html`<input type="hidden" name="due" value="${bill.due ?? ''}">`}
            <fieldset class="switcher three" ${bill && html`hidden`}><legend class="hidden">What happened?</legend>
                ${[['out', 'Spent'], ['in', 'Received'], ['save', 'Saved']].map(([value, label]) =>
                    html`<label><input type="radio" name="kind" value="${value}" ${kind === value && html`checked`}><span>${label}</span></label>`)}</fieldset>
            <label class="big-amount"><span class="hidden">Amount in rand</span><span aria-hidden="true">R</span>
                <input type="text" inputmode="decimal" name="amount" value="${forInput(amount)}" placeholder="0" required ${!bill && html`autofocus`} autocomplete="off" maxlength="12"></label>
            <p class="effect" data-effect aria-live="polite" hidden></p>
            <div class="only-out group" ${bill && html`hidden`}>
                <label><span class="hidden">What was it?</span><input type="text" name="text" value="${bill ? bill.budget.category : old && kind === 'out' ? old.text : ''}" placeholder="What was it?" maxlength="80" autocomplete="off" autocapitalize="sentences" enterkeyhint="done"></label>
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
    const budget = after.budgets.find(b => row.amount < 0 && same(b.category, row.category));
    if (budget && !budget.fixed) {
        const line = everydayLine(after, budget, after.pay);
        if (line.byDay && line.begun) {
            const spent = dailyPlan(after, line).list.find(d => d.date === row.date)?.spent ?? 0;
            over = spent > budget.perDay;
            parts.push(`${budget.category}: ${whole(spent)} of ${whole(budget.perDay)} ${row.date === book.today ? 'today' : 'that day'}.`);
        } else if (!line.skipped && !line.byDay) {
            over = line.over > 0;
            parts.push(over ? `${budget.category}: ${whole(line.over)} over the ${whole(line.limit)}.` : `${budget.category}: ${whole(line.left)} of ${whole(line.limit)} left.`);
        }
    } else if (budget) {
        const bill = billsIn(after, after.pay).find(b => b.budget.id === budget.id && b.paidOn === row.date);
        if (bill) parts.push(bill.paid ? `${budget.category} is paid.` : `${budget.category}: ${whole(bill.left)} still to pay.`);
    }
    if (then.afterBills !== now.afterBills || then.free !== now.free) {
        if (then.free < 0) over = over || row.amount < 0;
        parts.push(then.free < 0 ? `That leaves you ${shortBy(then.free)} short${then.afterBills < 0 ? '' : ' for ' + keptFor(then)}.` : `Leaves ${whole(then.perDay)} a day until payday.`);
    }
    return {over, text: parts.join(' ')};
}

// ---------- A payment from the bank ----------

/** @param form what you chose so far, to keep the counts right while you choose */
export function paymentSheet(c, {id}) {
    const {book} = c;
    const row = book.rows.find(other => other.id === id);
    const names = categoryNames(book);
    if (!names.some(name => same(name, SAVINGS))) names.push(SAVINGS);
    const keyword = suggestKeyword(row.text);
    return html`<h1 id="sheet-title">${shortName(row.text)}</h1>
        <p class="sheet-amount">${payment(row.amount)}</p>
        <p class="muted">${day(row.date, book.today)} · ${row.category === UNSORTED ? 'To sort' : row.category}${row.byHand && ', set by you'}<br><span class="raw">${row.text}</span></p>
        <form class="form" data-form="categorise"><input type="hidden" name="id" value="${row.id}">
            <fieldset><legend>Put it under</legend><div class="chips">${names.map(name => radio('category', name, name, same(name, row.category)))}</div>
                <label class="new-category">Or a new category<input type="text" name="newCategory" maxlength="50" autocomplete="off"></label></fieldset>
            <fieldset><legend>Do the same for others, now and later?</legend>
                ${[['any', 'All that look like this'], ['similar', 'Only around this amount'], ['one', 'Only this one']].map(([value, label]) => html`
                    <label class="choice"><input type="radio" name="scope" value="${value}" ${value === (amountVaries(book, row) ? 'any' : 'similar') && html`checked`}>
                        <span>${label}</span></label>`)}</fieldset>
            <details class="fine-tune"><summary>What counts as alike</summary>
                <label>Words in the bank's description<input type="text" name="keyword" value="${keyword}" autocomplete="off"></label>
                <label>"Around this amount" means within (%)<input type="number" name="margin" value="7.5" min="0" max="50" step="0.5"></label></details>
            <div data-preview></div>
            <div class="actions"><button type="submit">Save</button></div></form>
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

// ---------- Budgets ----------

export function budgetSheet({book}, {id, category = '', month, kind: wanted = 'everyday'}) {
    const old = book.budgets.find(b => b.id === id);
    const kind = old ? old.fixed ? 'bill' : old.perDay ? 'daily' : 'everyday' : wanted;
    const usual = usualSpending(book).perMonth(old?.category ?? category);
    const bill = month ? month + '-01' : book.pay.start;
    const skipped = old && isSkipped(old, bill);
    const seen = [...new Set(book.rows.filter(row => row.amount < 0 && same(row.category, old?.category)).map(row => row.date))].slice(0, 4);
    const which = old?.fixed && old.dueDay ? 'in ' + monthName(bill.slice(0, 7)) : 'this time';
    return html`<h1 id="sheet-title">${old?.category ?? (wanted === 'bill' ? 'Add a bill' : 'Add a budget')}</h1>
        ${old && html`<div class="skip"><span>${skipped ? 'Left out ' + which : 'Not needed ' + which + '?'}</span>
            <button type="button" class="link" data-do="skip-budget" data-id="${old.id}" data-month="${bill.slice(0, 7)}" data-skip="${skipped ? '' : 'yes'}">${skipped ? 'Count it again' : 'Leave it out'}</button></div>`}
        <form class="form" data-form="budget">${old && html`<input type="hidden" name="id" value="${old.id}">`}
            <datalist id="budget-names">${categoryNames(book).map(name => html`<option value="${name}"></option>`)}</datalist>
            <label>Category<input type="text" name="category" value="${old?.category ?? category}" list="budget-names" required maxlength="50" autocomplete="off"></label>
            <fieldset><legend>Kind</legend><div class="chips">
                ${radio('kind', 'everyday', 'Per payday', kind === 'everyday')}
                ${radio('kind', 'daily', 'Per day', kind === 'daily')}
                ${radio('kind', 'bill', 'Bill', kind === 'bill')}</div></fieldset>
            <label><span>Amount (R)</span><input type="text" inputmode="decimal" name="amount" value="${forInput(old?.perDay ?? old?.amount)}" required autocomplete="off">
                ${usual !== null && html`<span class="line-note">Lately about ${whole(usual)} a month.</span>`}</label>
            <label class="only-bill">Day of the month it goes off<span class="line-note">Empty means right after payday.</span><input type="number" name="dueDay" min="1" max="31" inputmode="numeric" value="${old?.dueDay ?? ''}">
                ${seen.length > 0 && html`<span class="line-note">Last seen ${seen.map(shortDay).join(', ')}</span>`}</label>
            <label class="only-daily">Start later, only this once<input type="date" name="startsOn" min="${book.pay.start}" value="${old?.startsOn >= book.pay.start ? old.startsOn : ''}"></label>
            <label class="only-everyday">Another amount, only until ${shortDay(book.pay.end)} (R)<input type="text" inputmode="decimal" name="once" value="${forInput(old && onceIn(old, book.pay))}" autocomplete="off"></label>
            <label class="only-everyday">Don't count single buys under (R)<input type="text" inputmode="decimal" name="ignoreUnder" value="${forInput(old?.ignoreUnder)}" autocomplete="off"></label>
            <div class="actions"><button type="submit">Save</button></div></form>
        ${old && html`<button type="button" class="link danger" data-do="remove-budget" data-id="${old.id}">Delete</button>`}`;
}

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
        ${field('monthly', 'I plan to save every payday (R)', goal.monthly)}
        ${field('saved', 'Saved so far (R)', goal.saved, 'After this it follows your payments: what you add as Saved, and transfers with "Savings" in the name.')}
        <div class="actions"><button type="submit">Save</button></div></form>`;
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

// ---------- How the number on Home is worked out ----------

/** A row of the sum. It takes you to what that amount is made of. */
const step = (name, amount, go) => html`<button type="button" class="line go" data-go="${go}"><span class="line-main">${name}</span><span class="line-amount">${rand(amount)}</span></button>`;
const total = (name, amount, short = false) => html`<div class="line sum"><span class="line-main">${name}</span><span class="line-amount ${short ? 'over' : ''}">${rand(amount)}</span></div>`;
const at = (page, params) => page + '?' + new URLSearchParams(params);

function working(c, {pay: start}) {
    const {book, now} = c;
    const pay = book.pays.find(other => other.start === start);
    return html`<h1 id="sheet-title">How this is worked out</h1><div class="working">${pay && pay !== book.pay ? workedBefore(book, pay) : html`
        ${step('At FNB' + (now.statementDate ? ' on ' + shortDay(now.statementDate) : ''), now.balance, 'payments')}
        ${now.typed.length > 0 && step('Added by you since', now.added, 'payments')}
        ${now.toPay.map(bill => step(bill.budget.category + (bill.due ? ', ' + shortDay(bill.due) : ''), -bill.left, at('category', {name: bill.budget.category})))}
        ${now.toPassOn > 0 && step('Received for someone else', -now.toPassOn, 'totals')}
        ${now.setAside > 0 && total('Until payday', now.afterBills)}
        ${now.kept.map(item => step('Kept for ' + item.category.toLowerCase(), -item.left, at('category', {name: item.category})))}
        ${total(now.free < 0 ? 'Short' : 'To spend', Math.abs(now.free), now.free < 0)}`}</div>
    ${!pay && now.countedFrom < book.today && html`<p class="muted">Nothing is known after ${day(now.lastKnown, book.today)}, so the days count from there.</p>`}
    ${!pay && now.free < 0 && html`<p>Lower a budget, or leave one out this time.</p><div class="actions"><button type="button" data-go="budget">Open my budgets</button></div>`}`;
}

/** The plan of an earlier payday next to what came in. */
function workedBefore(book, pay) {
    const {moneyIn, bills, everyday, unbudgeted, saved, unplanned} = budgetsIn(book, pay);
    const to = name => at('category', {name, pay: pay.start});
    return html`${step('Came in', moneyIn, at('income', {pay: pay.start}))}
        ${bills.filter(bill => !bill.skipped).map(bill => step(bill.budget.category, -Math.max(bill.expected, bill.spent), to(bill.budget.category)))}
        ${everyday.filter(line => !line.skipped).map(line => step(line.budget.category + ', the budget', -line.limit, to(line.budget.category)))}
        ${unbudgeted.map(item => step(item.category, -item.spent, to(item.category)))}
        ${saved !== 0 && step(SAVINGS, -saved, 'goal')}
        ${total(unplanned < 0 ? 'Over' : 'Not planned', Math.abs(unplanned), unplanned < 0)}`;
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

export const DRAWERS = {working, day: oneDay, entry, payment: paymentSheet, budget: budgetSheet, paydays, goal: goalSheet, import: importSheet, backup: backupSheet};
