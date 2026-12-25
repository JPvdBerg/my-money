// What slides in when you tap something. Each function returns the inside of the drawer.
// The forms are sent to forms.js.
//
// A drawer is built like a page: its name on top, then blocks, and at the bottom a bar with the
// buttons. What saving would do is in that bar too, so you see it before you press.

import {html, icon, ICONS} from './html.js';
import {actions, add, amountInput, block, choose, dateInput, field, fields, fold, foldRow, headline, hidden, lead, nothing, notice, openRow, pill, plainRow, press, radio, save, small, sums, switcher, textInput, title, top, withWord} from './blocks.js';
import {about, forInput, payment, rand, readAmount, shortBy, sum, whole} from './money.js';
import {addDays, day, daysBetween, shortDay, when} from './dates.js';
import {budgetsIn, countsOn, DAYS_FOR_THE_BANK, firstTime, goingOff, planFor, recordsOf, repaymentIn, timesOf, untilOf, usualSpending} from './engine.js';
import {categoryNames, inParts, isIn, isWaitingForPay, lastSalary, nextOrder} from './book.js';
import {suggestCategory} from './changes.js';
import {endOf, startOf, stretch} from './paydays.js';
import {budgetsFor, covers, isShared, kindOf, limitOf, listOf, membersOf, nameOf, plannedLater, thisTime, usualOn} from './plan.js';
import {iPaidSome, inAll, inBudget, minimumRow, paidOff, anyPayment, regularLine, toMinimum, toRepay} from './pages.js';
import {askedIn, CARD, cardAhead, hasMinimum, interestOver, isRepayment, plannedOff, USUAL_RATE} from './card.js';
import {findPot, INTEREST, isSavings, paidFrom, potsToPick} from './savings.js';
import {SAVINGS_DRAWERS} from './savings-screens.js';
import {allAhead, allNow} from './together.js';
import {face, faceOf, place} from './faces.js';
import {nameForBill, notPlanned, regularIn} from './regular.js';
import {containsKeyword, findRule, normalise, same, SAVINGS, shortName, STARTER_BILLS, STARTERS, suggestKeyword, UNSORTED} from './rules.js';

/** What the forms call your current account. In what is saved it is simply no account. */
export const BANK = 'bank';

const QUICK_CHOICES = 6;  // the ones you see at once: about two rows on a phone
const FIRST_TO_PICK = 7;

/**
 * Your categories as chips. The first are in sight, the rest and a new one are behind More.
 * @param budgets the budgets that a new one can be a part of. That is only asked once you type one
 */
const categoryChips = (question, names, pick, {quiet = false, open = false, budgets = []} = {}) => choose(question, names.slice(0, QUICK_CHOICES).map(pick), {quiet, more: html`
    <details class="more-choices" ${open && html`open`}><summary>More</summary><div class="chips">${names.slice(QUICK_CHOICES).map(pick)}</div>
        ${field('Or a new one', textInput('newCategory', '', html`maxlength="50" placeholder="Such as Hair products"`))}
        ${budgets.length > 0 && html`<div class="if-new">${choose('Is it part of a budget?', [radio('under', '', 'No', true), ...budgets.map(budget => radio('under', budget.id, nameOf(budget)))])}</div>`}</details>`});
const roomIn = book => budgetsFor(book, book.pay).filter(budget => !budget.fixed && !isRepayment(book, budget));

// ---------- Add a payment ----------

/** The first date you can still add something for. Before that, the statement is complete. */
export const earliestEntry = book => {
    const last = book.rows.find(row => !row.typed)?.date;
    return last ? addDays(last, -DAYS_FOR_THE_BANK) : null;
};

/** Your categories. Without a statement you have few, so then there are some to start with. */
function namesToPick(book, starters = STARTERS) {
    const own = categoryNames(book);
    return book.hasStatement ? own : [...own, ...starters.map(book.called).filter(name => !own.some(other => same(other, name)))];
}

/** Categories to tap: budgets first, then what you buy most. */
function choices(book) {
    const weight = new Map();
    const add = (category, amount) => weight.set(category, (weight.get(category) ?? 0) + amount);
    for (const row of book.parts) {
        // In a shop, and not a debit order.
        if (row.amount < 0 && (row.typed || normalise(row.text).startsWith('PURCH '))) add(row.category, 1);
    }
    budgetsFor(book, book.pay).filter(b => !b.fixed).forEach(b => membersOf(b).forEach(name => add(name, 1000)));
    if (!book.hasStatement) STARTERS.forEach(name => add(book.called(name), 0.5)); // before your bills
    return namesToPick(book).filter(name => !same(name, SAVINGS)).sort((a, b) => (weight.get(b) ?? 0) - (weight.get(a) ?? 0));
}

/** What your plan says you get this payday, also if you are paid a few days early. */
function expectedPay(book) {
    const salary = book.incomes.find(income => income.id === 'salary');
    const next = book.coming[0];
    const early = !isWaitingForPay(book) && next && daysBetween(book.today, next.start) <= 10;
    return salary ? thisTime(salary, early ? next : book.pay).amount || salary.amount : null;
}

/** Money you only moved: to or from your savings, or to your card. */
export const isMoved = (book, row) => isSavings(row) || (Boolean(book.card) && row.amount < 0 && row.account !== CARD && same(row.category, book.card.category));

/** Where a payment that you moved came from, and where it went. */
export const wayOf = row => isSavings(row) ? row.amount > 0 ? {from: row.pot, to: BANK} : {from: row.account ?? BANK, to: row.pot} : {from: row.account ?? BANK, to: CARD};

/** The amount, big. The keys for numbers on a phone often have no plus, so there is one next to it: 45 + 30 is fine. */
const bigAmount = (question, value, extra = '') => html`<div class="big-amount"><label><span class="hidden">${question}</span><span aria-hidden="true">R</span>
    <input type="text" inputmode="decimal" name="amount" value="${value}" placeholder="0" required ${extra} autocomplete="off" maxlength="60"></label>
    <button type="button" class="round quiet" data-plus aria-label="Add another amount to it">${icon(ICONS.plus)}</button></div>`;

/**
 * Made to be quick at the till: amount, what it was, done.
 *
 * Every payment is one of three: you spent it, you received it, or you only moved it from one of your
 * own accounts to another. What you spent can be paid with your card or from your savings too.
 * @param data {id} to change one, {bill, due} to pay a bill, or {kind} for a new one: out, in, payday
 *        or move. from and to say which accounts, amount what is filled in already, and plan which
 *        planned purchase it is
 */
export function entry({book, now}, data) {
    const bill = data.bill && now.toPay.find(b => b.budget.id === data.bill && (b.due ?? '') === data.due);
    const old = data.id ? book.rows.find(row => row.id === data.id) : null;
    const kind = old ? (isMoved(book, old) ? 'move' : old.amount > 0 ? 'in' : 'out') : data.kind === 'payday' ? 'in' : data.kind ?? 'out';
    const pots = [...potsToPick(book), ...book.pots.filter(pot => pot.closed && old && [old.account, old.pot].includes(pot.id))].map(pot => [pot.id, pot.name]);
    const plan = data.plan && findPot(book, data.from).spends.find(item => item.id === data.plan);
    const way = old && kind === 'move' ? wayOf(old) : {from: data.from ?? BANK, to: data.to ?? (data.from ? BANK : pots[0]?.[0])};
    const sure = bill ? bill.budget.category : null; // then there is nothing to choose
    const [hasFrom, hasTo] = [data.from, data.to].map(id => Boolean(id) && !old); // you came from a button that says which one
    const isClear = Boolean(sure || plan || hasTo || (hasFrom && (data.from === CARD || kind === 'move')));
    const salary = lastSalary(book);
    const amount = old ? Math.abs(old.amount) : bill ? bill.left : plan ? plan.amount : data.amount ? Number(data.amount) : data.kind === 'payday' ? expectedPay(book)
        : data.to === CARD ? repaymentIn(book, book.pay)?.left || null : null;
    const date = old?.date ?? book.today;
    const yesterday = addDays(book.today, -1);
    const names = choices(book).filter(name => !same(name, book.card?.category)); // paying off your card is Moved
    const chosen = kind !== 'out' ? null : sure ?? old?.category ?? (plan ? suggestCategory(book, plan.text, false) : null);
    const incomes = [...new Set(book.rows.filter(row => row.amount > 0 && ![UNSORTED, SAVINGS, INTEREST].includes(row.category)
        && !same(row.category, salary?.category)).map(row => row.category))].slice(0, 5);
    const pick = name => radio('category', name, name, chosen && same(chosen, name));
    const accounts = (name, list, picked) => list.map(([id, label]) => radio(name, id, label, id === picked));
    // Before you have any savings, money can only go to them.
    const [bank, card, savings] = [[[BANK, 'Current account']], book.card ? [[CARD, 'Credit card']] : [], pots.filter(([id]) => findPot(book, id))];
    const isElse = id => ([other]) => old || other !== id;
    const from = [...bank, ...savings].filter(isElse(data.to)), to = [...pots, ...(savings.length ? bank : []), ...card].filter(isElse(data.from));
    const [noFrom, noTo] = [from.length < 2 || hasFrom, to.length < 2 || hasTo], others = card.length + savings.length > 0; // then you can choose what you paid with
    const isPayday = data.kind === 'payday' || (old && same(old.category, salary?.category ?? book.called('Income')));
    const heading = old ? ['Change this payment'] : bill ? [sure] : plan ? [plan.text] : data.to === CARD ? ['Paid off on my card'] : data.from === CARD ? ['Bought with my card']
        : data.to || data.from || data.into ? [data.source ?? (data.from ? 'Take money out' : 'Add money'), findPot(book, data.to ?? data.from ?? data.into)?.name ?? ''] : ['Add a payment'];
    return html`${title(...heading)}
        <form class="form entry" data-form="entry">
            ${hidden({id: old?.id, due: bill ? bill.due ?? '' : null, plan: plan?.id})}
            ${switcher('What happened?', 'kind', [['out', 'Spent'], ['in', 'Received'], ['move', 'Moved']].filter(([one]) => !hasFrom || one !== 'in'), kind, '', isClear)}
            ${fields(html`${bigAmount('Amount in rand', forInput(amount), !bill && html`autofocus`)}
                <label class="only-out" ${sure && html`hidden`}><span class="hidden">What was it?</span><input type="text" name="text" value="${sure ?? plan?.text ?? (old && kind === 'out' ? old.text : '')}" placeholder="What was it?" maxlength="80" autocomplete="off" autocapitalize="sentences" enterkeyhint="done"></label>
                <label class="only-in"><span class="hidden">What was it?</span><input type="text" name="incomeText" value="${old && kind === 'in' ? old.text : ''}" placeholder="What was it? (you can skip this)" maxlength="80" autocomplete="off"></label>`)}
            <div class="block fields only-out" ${sure && html`hidden`}>${categoryChips(old?.parts ? 'Category of the rest' : 'Category', names, pick, {open: chosen && kind === 'out' && names.indexOf(chosen) >= QUICK_CHOICES, budgets: roomIn(book)})}</div>
            ${old && splitBlock(book, old, 'only-out')}
            ${fields(choose('Where from?', html`
                ${radio('source', 'payday', 'Payday', isPayday)}
                ${savings.length > 0 && radio('source', INTEREST, INTEREST, data.source === INTEREST || (old && same(old.category, INTEREST)))}
                ${incomes.map(name => radio('source', name, name, old && same(old.category, name)))}
                ${radio('source', '', 'Something else', old && kind === 'in' && old.category === UNSORTED)}`), 'only-in')}
            <div class="block fields only-move" ${noFrom && noTo && html`hidden`}>${choose('From', accounts('from', from, way.from), {off: noFrom})}
                ${choose('To', accounts('to', to, way.to), {off: noTo})}</div>
            ${fields(html`${others && html`${choose('Paid with', accounts('account', [...bank, ...card, ...savings], old?.account ?? (kind === 'out' && data.from ? data.from : BANK)), {kind: 'only-out', off: hasFrom && !plan})}
                    ${choose('Into', accounts('into', [...bank, ...savings, ...card], old?.account ?? data.into ?? BANK), {kind: 'only-in not-payday', off: !old && Boolean(data.into)})}`}
                <fieldset><legend>When</legend><div class="chips when">
                ${radio('when', book.today, 'Today', date === book.today)}
                ${(others || (earliestEntry(book) ?? '') <= yesterday) && radio('when', yesterday, 'Yesterday', date === yesterday)}
                ${radio('when', 'other', 'Another day', date < yesterday)}</div>
                <label class="other-day"><span class="hidden">Which day</span>${dateInput('date', date, html`max="${book.today}" min="${others ? '' : earliestEntry(book) ?? ''}"`)}</label></fieldset>`)}
            ${actions(html`${old && press('remove-entry', 'Delete', html`data-id="${old.id}"`, 'danger')}<button type="submit" data-add>${old ? 'Save' : 'Add'}</button>`)}</form>`;
}

// ---------- One payment for more than one thing ----------

/** What of a payment was for something else, and the way to say so. Money you only moved can't be split. */
function splitBlock(book, row, kind = '') {
    if (row.amount > 0 || row.category === UNSORTED || isMoved(book, row)) return '';
    const more = html`data-open="part" data-id="${row.id}"`;
    return html`<div class="block ${kind}">${row.parts ? html`<h2>Split off${add(more, 'a part')}</h2>
        ${row.parts.slice(1).map(part => openRow(html`${more} data-was="${part.category}"`, part.category, '', rand(-part.amount), face(part.category)))}` : openRow(more, 'Split it')}</div>`;
}

/** How much of it was for something else, and what. The rest stays where it is. */
function partSheet({book}, {id, was = null}) {
    const row = book.rows.find(other => other.id === id), others = inParts(row).filter(part => !was || !same(part.category, was));
    const part = was && row.parts.find(one => same(one.category, was));
    const names = choices(book).filter(name => !same(name, book.card?.category) && !others.some(other => same(other.category, name)));
    return html`${title('Split it', `${row.typed ? row.text : shortName(row.text)}, ${rand(-row.amount)}`)}
        <form class="form" data-form="part">${hidden({id, was})}
            ${fields(bigAmount('How much of it, in rand', forInput(part ? -part.amount : null), html`autofocus`), '', 'How much to split off?')}
            ${fields(categoryChips('What was it for?', names, name => radio('category', name, name, was && same(was, name)), {open: was && names.findIndex(name => same(name, was)) >= QUICK_CHOICES, budgets: roomIn(book)}))}
            ${actions(html`${was && press('remove-part', 'Put it back', html`data-id="${id}" data-was="${was}"`, 'danger')}${save()}`)}</form>`;
}

// ---------- A payment from the bank ----------

/** A category, or for savings which of them: pot:... This is what the form sends. */
export const placeOf = row => isSavings(row) ? 'pot:' + row.pot : row.category;

/** Where it can go: where it is now, then the most likely ones, and your savings last. Each is [place, name]. */
function placesFor(book, row) {
    const cameIn = name => book.rows.filter(other => other.amount > 0 && same(other.category, name)).length;
    const names = row.amount > 0 ? choices(book).sort((a, b) => cameIn(b) - cameIn(a)) : choices(book);
    const pots = book.pots.some(pot => pot.closed && pot.id === row.pot) && isSavings(row) ? book.pots : potsToPick(book);
    const all = [...names.map(name => [name, name]), ...pots.map(({id, name}) => ['pot:' + id, pots.length > 1 ? 'Savings: ' + name : SAVINGS])];
    const isNow = ([place]) => same(place, placeOf(row));
    return [...all.filter(isNow), ...all.filter(place => !isNow(place))].filter(([place]) => place !== UNSORTED);
}

/** What to do with others like it is only asked if there is something to do, see live() in app.js. */
export function paymentSheet({book}, {id}) {
    const row = book.rows.find(other => other.id === id);
    const pick = ([place, name]) => radio('category', place, name, same(place, placeOf(row)));
    const others = html`<div class="block" data-then ${!row.byHand && html`hidden`}>
                <h2>Do the same for others?</h2><p class="intro">Now and later.</p>
                <fieldset><legend class="hidden">Do the same for others?</legend>
                    ${[['any', 'All that look like this'], ['similar', 'Only around this amount'], ['one', 'Only this one']].map(([value, label]) => html`
                        <label class="choice"><input type="radio" name="scope" value="${value}" ${value === (amountVaries(book, row) ? 'any' : 'similar') && html`checked`}>
                            <span>${label}</span></label>`)}</fieldset>
                <div data-preview></div>
                ${foldRow('What counts as alike', '', html`<div class="fields">
                    ${field('Words in the bank\u2019s description', textInput('keyword', suggestKeyword(row.text)))}
                    ${field('Around this amount means within (%)', html`<input type="number" name="margin" value="7.5" min="0" max="50" step="0.5">`)}</div>`)}</div>`;
    return html`${title(shortName(row.text))}
        ${top(html`${headline(payment(row.amount))}${lead(html`${day(row.date, book.today)}${row.byHand && ', sorted by you'}<br><span class="raw">${row.text}</span>`)}`)}
        <form class="form" data-form="categorise"><input type="hidden" name="id" value="${row.id}">
            ${fields(categoryChips(row.parts ? 'Put the rest under' : 'Put it under', placesFor(book, row).filter(([place]) => !row.parts || !(place.startsWith('pot:') || same(place, book.card?.category))), pick, {budgets: row.amount < 0 ? roomIn(book) : []}))}
            ${splitBlock(book, row)}
            ${row.parts ? hidden({scope: 'one'}) : others}
            ${actions(html`${row.byHand && !row.parts && press('let-rules-decide', 'Let my rules decide', html`data-id="${row.id}"`)}<button type="submit" data-then ${!row.byHand && html`hidden`}>Save</button>`)}</form>`;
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

const TO_CHOOSE = 4; // times in a row of chips. For later ones you go there first, under Plan ahead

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
            ${ahead && notice(`You planned ${whole(usualOn(ahead, ahead.begins))}${ahead.perDay ? ' a day' : ''}${isShared(ahead) ? ' for ' + nameOf(ahead) : ''} from ${shortDay(ahead.begins)}. Save it here and it starts ${wanted === book.pay ? 'now' : 'on ' + startOf(wanted)}. It stays one budget.`)}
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
        ${!fixed && times.length > 1 && fields(choose('When', times.filter((other, i) => i < TO_CHOOSE || other === time).map(other => radio('time', other.key, start(other.label), other.key === time.key)), {quiet: true}))}
        ${switcher('For how long?', 'scope', [['once', 'Just this time'], ['on', time.pay === book.pay ? 'From now on' : 'From ' + startOf(time.pay) + (time.pay.guessed ? '' : ' on')]], once ? 'once' : 'on', 'scope')}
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
    const row = (name, amount, more) => openRow(html`data-open="budget" ${more}`, name, '', amount, face(name));
    const taken = all.filter(item => planned(item.name));
    const free = all.filter(item => !planned(item.name)).map(item => {
        const ahead = plannedLater(book.budgets, item.name, pay);
        return row(item.name, ahead ? small('from ' + shortDay(ahead.begins)) : cost(item) ? about(cost(item)) : '', html`data-category="${item.name}" data-kind="${kind}" data-pay="${pay.start}"`);
    });
    const another = pill(html`data-open="budget" data-category="" data-kind="${kind}" data-pay="${pay.start}"`, isBill ? 'New bill' : 'New category');
    const found = isBill && pay === book.pay ? notPlanned(book) : [];
    return html`${title(isBill ? 'Which bill?' : 'A budget for what?')}
        ${found.length > 0 && block(fold(found.map(one => regularLine(one, book))), 'Found on your statement', '', 'These go off every month.')}
        ${block(fold(free, FIRST_TO_PICK), 'Your categories', another, all.some(cost) && (bySpent ? `With what you spent since ${shortDay(pay.start)}.` : 'With what you usually spend in a month.'))}
        ${taken.length > 0 && block(foldRow('Already in your plan', small(taken.length), taken.map(({name}) => {
            const budget = planned(name), isEqual = isShared(budget) && !budget.inside;
            if (budget.inside && !same(name, budget.category)) return openRow(html`data-open="${pay === book.pay ? 'inside' : 'budget'}" data-id="${budget.id}" data-was="${name}" data-pay="${pay.start}"`, name, '', small('in ' + nameOf(budget)), face(name));
            return row(name, html`${whole(usualOn(budget, pay.start))}${(budget.perDay || isEqual) && html` ${small([budget.perDay && 'a day', isEqual && 'shared'].filter(Boolean).join(', '))}`}`, html`data-id="${budget.id}" data-pay="${pay.start}"`);
        })))}`;
}

/** The categories you can make a budget for, and what they cost you. The most expensive first. */
function toBudgetFor(book, starters) {
    const {perMonth} = usualSpending(book);
    const isOnlyIn = category => { const rows = book.parts.filter(row => same(row.category, category)); return rows.length > 0 && rows.every(row => row.amount > 0); };
    return namesToPick(book, starters).filter(name => !same(name, SAVINGS) && !book.leftOut.some(other => same(other, name)) && !isOnlyIn(name))
        .map(name => ({name, spent: spentIn(book, name, book.pay), usual: perMonth(name) ?? 0})).sort((a, b) => b.usual - a.usual);
}

/** Something that goes off every month: what it costs you, and a way to put it in your plan. */
function regularSheet(c, {words}) {
    const {book} = c, one = regularIn(book).find(other => other.words === words);
    if (!one) return html`${title('Every month')}${notice('This does not go off every month any more.')}`;
    const {name, rows, price, fee, cost, day: usualDay, next, budget} = one;
    const says = html`${about(cost * 12)} a year${next > book.today && `. The next one is about ${shortDay(next)}`}`;
    return html`${title(name)}
        ${top(html`${headline(rand(cost), 'a month')}${lead(says)}`)}
        ${fee > 0 && sums(html`${plainRow('What it costs', rand(price))}${plainRow('Bank fee, because it is abroad', rand(fee))}${plainRow('Together', rand(cost), 'sum')}`)}
        ${budget ? html`${notice(budget.fixed ? 'This is one of your bills.' : `The money for it is in a budget: ${inBudget(one, book)}.`)}${paidRows(c, rows)}`
            : html`<form class="form" data-form="regular">${hidden({words})}
            ${fields(html`${field('Name', textInput('category', nameForBill(book, one), html`required maxlength="50"`))}
                ${field('Amount (R)', amountInput('amount', forInput(price), 'required'))}
                ${field('Day of the month it goes off', html`<input type="number" name="dueDay" min="1" max="31" inputmode="numeric" value="${usualDay}" required>`)}`, '', 'Make it a bill', 'Then the app keeps the money for it.')}
            ${paidRows(c, rows)}
            ${actions(save('Make it a bill'))}</form>`}`;
}
const paidRows = (c, rows) => block(fold(rows.map(row => anyPayment(c, row, day(row.date, c.book.today)))), 'Payments');

const FIRST_TO_SHARE = 5;

/** Whether a category can't come into this budget, because it is a bill or shares another one already. */
const isTaken = (book, {id, category: own}, category, pay = book.pay) => book.budgets.some(other => other.id !== id && (other.only ? isIn(pay, other.only) : !(other.ends <= pay.start))
    && covers(other, category) && (other.fixed || (isShared(other) && !covers(other, own))));

/** Which other categories use the same budget. */
function shareBox(book, budget, name, pay, id) {
    const shared = budget?.shared ?? [];
    const isOn = category => shared.some(other => same(other, category));
    const names = toBudgetFor(book).map(item => item.name).filter(other => !same(other, name) && (isOn(other) || !isTaken(book, {id, category: name}, other, pay)));
    names.sort((a, b) => Number(isOn(b)) - Number(isOn(a)));
    const chip = other => html`<label class="chip"><input type="checkbox" name="shared" value="${other}" ${isOn(other) && html`checked`}><span>${other}</span></label>`;
    const first = Math.max(FIRST_TO_SHARE, shared.length), all = budget && listOf(membersOf(budget));
    return foldRow(!shared.length ? 'Share it with another category' : budget.inside ? `With ${listOf(shared)} in it` : 'Shared with ' + listOf(shared), '', html`<div class="fields">
        <input type="hidden" name="sharing" value="yes">
        ${choose('Share it with', names.slice(0, first).map(chip), {quiet: true, more: html`<details class="more-choices"><summary>More</summary><div class="chips">${names.slice(first).map(chip)}</div>
            ${field('Or a new one', textInput('newShared', '', html`maxlength="50" placeholder="Such as Hair products"`))}</details>`})}
        ${shared.length > 0 && choose('What do you call it?', [radio('called', 'own', name, budget.inside), radio('called', 'all', all, !budget.inside)])}
        ${notice(html`<span data-share aria-live="polite"></span>`)}</div>`, '', 'not-bill');
}

/**
 * Something inside a budget, such as hair products in your groceries. It uses the same money, so there is
 * no second budget to look after. You can say how much of it that should be at most.
 * @param was the one that you are changing, or nothing if it is new
 */
function insideSheet({book}, {id, was = null}) {
    const budget = book.budgets.find(other => other.id === id);
    const names = toBudgetFor(book).map(item => item.name).filter(name => !covers(budget, name) && !isTaken(book, budget, name));
    const pick = name => radio('category', name, name), most = was && limitOf(budget, was);
    return html`${title(was ?? 'A budget inside', (was ? 'in ' : '') + nameOf(budget))}
        <form class="form" data-form="inside">${hidden({id, was})}
            ${fields(html`${field(was ? 'Name' : 'What is it?', textInput('newCategory', was ?? '', html`maxlength="50" ${was ? html`required` : html`autofocus placeholder="Such as Hair products"`}`))}
                ${!was && names.length > 0 && choose('Or one you have', names.slice(0, FIRST_TO_SHARE).map(pick), {more: names.length > FIRST_TO_SHARE && html`<details class="more-choices"><summary>More</summary><div class="chips">${names.slice(FIRST_TO_SHARE).map(pick)}</div></details>`})}
                ${field(`At most, ${budget.only ? 'this payday' : 'every payday'} (R)`, amountInput('most', forInput(most)), 'You can leave this empty.')}`)}
            ${actions(html`${was && press('take-out', 'Take it out', html`data-id="${id}" data-was="${was}"`, 'danger')}${save()}`)}</form>`;
}

/** The categories you chose to share it with. */
export const sharedIn = form => [...new Set([...form.getAll('shared'), form.get('newShared')?.trim()].filter(name => name && !same(name, form.get('category').trim())))];

/** What sharing means for these categories, while you choose them. */
export function shareNote({book}, form) {
    const names = [form.get('category').trim(), ...sharedIn(form)];
    if (names.length < 2) return 'They get one amount together. What one uses, the other can\u2019t.';
    const {perMonth} = usualSpending(book);
    const [amount, spent, usual] = [readAmount(form.get('amount')), sum(names, name => spentIn(book, name, book.pay)), sum(names, name => perMonth(name) ?? 0)];
    return [amount && form.get('called') !== 'own' && `Split evenly that is ${about(amount / names.length)}${form.get('kind') === 'daily' ? ' a day' : ''} each, but one can use more and leave less for the ${names.length > 2 ? 'others' : 'other'}.`,
        form.get('pay') === book.pay.start && spent > 0 && `Together you spent ${about(spent)} since ${shortDay(book.pay.start)}.`,
        usual > 0 && `Usually that is about ${about(usual)} a month.`].filter(Boolean).join(' ');
}

/** What went to a category in one stretch, without what you paid from your savings. That uses no budget. */
const spentIn = (book, category, pay) => sum(book.parts.filter(row => row.amount < 0 && !paidFrom(row) && isIn(pay, row.date) && same(row.category, category)), row => -row.amount);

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
    const seen = [...new Set(book.parts.filter(row => row.amount < 0 && same(row.category, record?.category)).map(row => row.date))].slice(0, 4);
    const nameBox = !record && name ? hidden({category: name})
        : field(type === 'budget' && record ? 'Category' : 'What is it?', textInput('category', name, html`required maxlength="50"`), type === 'budget' && (record ? 'Give it another name, and its payments come along.' : 'A new category, to choose when you add a payment.'));
    const isBill = kind === 'bill', forCard = type === 'budget' && isRepayment(book, record ?? ahead ?? {category: name});
    const guess = isBill && record ? countsOn(book, {record, pay, due}) : null;
    const last = isBill && !record && book.parts.find(row => row.amount < 0 && same(row.category, name));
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
        ${radio('only', 'no', now ? 'Every payday' : 'From ' + startOf(pay) + ' on', !record?.only)}
        ${radio('only', 'yes', now ? 'Only until ' + endOf(pay) : 'Only ' + stretch(pay), record?.only)}`);
    const what = type === 'income' ? 'Name' : isBill ? 'Name, kind and day' : 'Name, kind and small buys';
    const more = (name, boxes, kind = '') => foldRow(name, '', html`<div class="fields">${boxes}</div>`, '', kind);
    const stop = record && type !== 'saving' && (record.later?.[pay.start] !== undefined && !now
        ? press('undo-from', 'Undo this change', html`data-type="${type}" data-id="${record.id}" data-pay="${pay.start}"`)
        : press('stop', now || record.only ? 'Delete' : 'Stop from ' + startOf(pay), html`data-type="${type}" data-id="${record.id}" data-pay="${pay.start}"`, 'danger'));
    return html`<form class="form" data-form="budget">${hidden({type, id: record?.id, pay: pay.start, due})}
        ${type === 'saving' ? fields(amountBox) : forCard ? fields(html`${hidden({category: name, kind: isBill ? 'everyday' : kind})}${amountBox}${howLong}`) : record ? html`${fields(html`${amountBox}${howLong}`)}<div class="block">${share}${more(what, html`${nameBox}${kindBox}${dayBox}${small}`)}</div>`
            : html`${fields(html`${nameBox}${amountBox}${kindBox}${dayBox}${howLong}`)}${type === 'budget' && html`<div class="block not-bill">${share}${more('Small buys', small, 'only-everyday')}</div>`}`}
        ${actions(html`${stop}${save()}`)}</form>`;
}

/** Another name for a category that has no budget. One that has gets it where you edit that. */
const renameSheet = (c, {category}) => html`${title('Another name', category)}
    <form class="form" data-form="rename">${hidden({was: category})}
        ${fields(field('Name', textInput('name', category, html`required autofocus maxlength="50"`), 'Its payments and rules come along.'))}
        ${actions(save())}</form>`;

/** Pick which one should be different, for the button under Changes. It says what you will see there. */
const pickBudget = ({book}) => html`${title('What will be different?')}
    ${block(['income', 'budget', 'saving'].flatMap(type => recordsOf(book, type).map(record => {
        const time = firstTime(book, type, record);
        if (!time) return '';
        const {once, skip} = thisTime(record, time.pay, time.due);
        const amount = about(once ?? countsOn(book, time));
        return openRow(html`data-open="budget" data-type="${type}" data-id="${record.id}" data-scope="once"`, nameOf(record), '', skip ? small('Left out') : record.perDay ? withWord(amount, 'a day') : amount, faceOf(type, record));
    })))}`;

/** Everything you expect to come in. */
const incomes = ({book}) => {
    const next = book.coming[0] ?? book.pay;
    return html`${title('Income')}
        ${block(book.incomes.length ? book.incomes.map(record => openRow(html`data-open="budget" data-type="income" data-id="${record.id}" data-pay="${next.start}"`, record.category, '', whole(thisTime(record, next).amount), place('income')))
            : nothing('Nothing yet.'), 'What comes in', add(html`data-open="budget" data-type="income" data-pay="${next.start}"`, 'income'), book.coming.length ? 'What you expect ' + (next.guessed ? startOf(next) : 'on ' + day(next.start, book.today)) + '.' : 'What you expect every payday.')}`;
};

// ---------- Paydays ----------

export function paydays({book}) {
    const {today, calendar} = book;
    const likely = calendar.filter(one => one.guessed).map(one => one.date);
    const coming = book.paydays.filter(date => date > today);
    const past = book.paydays.filter(date => date <= today).reverse();
    const box = (content, was = '') => html`<form data-form="payday" class="inline">${was && hidden({was})}${content}</form>`;
    const line = date => foldRow(day(date, today), small(date === book.pay.start ? 'started this stretch' : when(date, today)), box(html`<input type="date" name="date" value="${date}" required aria-label="Move to">
        <button type="submit">Move</button>${press('remove-payday', 'Remove', html`data-date="${date}"`, 'danger')}`, date));
    return html`${title('Your paydays')}
        ${block(box(html`<input type="date" name="date" required min="${addDays(today, 1)}" aria-label="New payday"><button type="submit">Add</button>`), 'Add a payday', '', 'Your budgets and bills start over on it.')}
        ${block(coming.length ? coming.map(line) : nothing('None yet.'), 'To come', '', coming.length > 0 && 'You are sure of these.')}
        ${likely.length > 0 && block(fold(likely.map(date => foldRow('About ' + day(date, today), small(when(date, today)),
            box(html`<input type="date" name="date" value="${date}" required aria-label="The real day"><button type="submit">Set</button>`, date)))), 'Estimated', '', 'Likely days, going by your other paydays. Set the real one when you know it, and your plan moves along.')}
        ${past.length > 0 && block(foldRow('Earlier', small(past.length), past.map(line)))}`;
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
        ${card ? html`<div class="block fields" data-more hidden>${choose('Why is it more?', html`${radio('bought', 'yes', 'I bought things with it', true)}${radio('bought', 'no', 'Only correct it', false)}`)}</div>`
            : notice('From here the app follows it: what you buy with it, what you pay off, and the interest.')}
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
    const {book, now} = c, {card} = book;
    const next = cardAhead(book, null, now.forCard).steps.find(step => step.pay !== book.pay);
    const most = Math.max(1000, Math.ceil(card.owed / 100000) * 1000);
    return html`${title('When it is paid off')}
        <form class="form what-if">${top(html`<p class="lead" id="finish">${paidOff(c)}</p>
            <input type="range" name="repay" min="250" step="250" max="${most}" value="${(next?.planned || next?.amount || 0) / 100}" aria-label="What if I paid this much every payday">`)}</form>
        ${notice('Slide to try another amount. It counts on nothing new being bought with the card.')}`;
}

/** What it costs to owe it. */
function interestSheet({book, now}) {
    const {card} = book, {date, interest, bills} = cardAhead(book, null, now.forCard), next = bills.find(bill => bill.made > book.today);
    return html`${title('Interest', date && 'until it is paid off')}
        ${top(date ? headline(about(interest)) : headline(about(interestOver(card, card.owed, 30)), 'every month'))}
        ${block(html`${plainRow('Every day now', rand(interestOver(card, card.owed, 1)))}${next?.due && plainRow('Added on ' + shortDay(next.made), about(next.interest))}`)}
        ${notice(`Worked out at ${card.rate}% a year. FNB adds it once a month, on your statement, and then the app adds it too. Until the card is paid off, what you buy with it costs interest from the same day.`)}`;
}

/** What you bought with your card and did not pay back yet: the newest ones that come to that amount. */
function keptForCard(c) {
    const {book, now} = c, bought = book.card.moves.filter(row => row.account === CARD && row.amount < 0).toReversed();
    let seen = 0;
    const rows = bought.filter(row => { const isIn = seen < now.forCard; seen -= row.amount; return isIn; });
    return html`${title('Kept for your card')}
        ${top(html`${headline(about(now.forCard), 'kept')}${lead('You bought this with your card, so it is spent. The money for it waits on your account until you pay it off.')}`)}
        ${block(fold(rows.map(row => anyPayment(c, row, shortDay(row.date)))), 'What you bought')}
        ${actions(html`<button type="button" data-open="entry" data-kind="move" data-to="${CARD}" data-amount="${now.forCard}">Pay it off</button>`)}`;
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
        ${!bill.paid && pay.end > today && actions(pay === book.pay ? iPaidSome
            : html`<button type="button" class="quiet" ${toRepay(book, pay)}>${plannedOff(book, pay) ? 'Change what I pay off' : 'Plan to pay off more'}</button>`)}`;
}

const fileInput = accept => html`<input type="file" name="file" accept="${accept}" required>`;

export const importSheet = () => html`${title('Update from FNB')}
    <form class="form" data-form="import">
        ${fields(html`<ol class="steps"><li>In FNB online banking, download your transaction history as CSV.</li><li>Choose the file here. The zip is fine as it is. On an Android phone you can also share it with Vasbyt from the app it is in.</li></ol>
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
    ${notice('Your payments, budgets, bills, paydays, savings and card go, on all your devices. Save a backup first if you may want them again.', true)}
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
        ${typed.length > 0 && block(typed.map(row => anyPayment(c, row, shortDay(row.date))), 'Added by you')}
        ${actions(c.book.start ? html`<button type="button" class="quiet" data-open="start">My account says something else</button>`
            : html`<button type="button" class="quiet" data-open="import">Update from FNB</button>`)}`;
}

// ---------- How the number on Home is worked out ----------

/** A row of the sum. It takes you to what that amount is made of: a page, or another drawer. */
const step = (name, amount, go, open) => openLine(name, amount, open ? html`data-open="${open}"` : html`data-go="${go}"`);
const openLine = (name, amount, to) => html`<button type="button" class="line go" ${to}><span class="line-main">${name}</span><span class="line-amount">${rand(amount)}</span></button>`;
const total = (name, amount, short = false) => plainRow(name, html`<span class="${short ? 'over' : ''}">${rand(amount)}</span>`, 'sum');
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
            ${now.afterBills !== now.free && total('Until payday', now.afterBills)}
            ${now.kept.map(item => step('Kept for ' + item.name.toLowerCase(), -item.left, at('category', {name: item.category, ...(item.isShared && {together: 'yes'})})))}
            ${now.forCard > 0 && step('Kept for your card', -now.forCard, null, 'kept-card')}
            ${now.forSavings > 0 && step('Kept for savings', -now.forSavings, null, 'kept-savings')}
            ${total(now.free < 0 ? 'Short' : 'To spend', Math.abs(now.free), now.free < 0)}`)}
        ${!pay && now.countedFrom < book.today && notice(`Nothing is known after ${day(now.lastKnown, book.today)}, so the days count from there.`)}
        ${!pay && now.free < 0 && html`${notice('Lower a budget, or leave one out this time.')}${actions(html`<button type="button" data-go="budget">Open my budgets</button>`)}`}`;
}

/** The plan for a payday still to come. Every row opens what it is about. */
function workedAhead(book, pay) {
    const {incomes, bills, everyday, savings, left} = planFor(book, pay);
    const row = (type, record, amount, name = nameOf(record), open = html`data-open="budget" data-type="${type}" data-id="${record.id}" data-pay="${pay.start}"`) => html`<button type="button" class="line go" ${open}>
        <span class="line-main">${name}</span><span class="line-amount">${rand(amount)}</span></button>`;
    return html`${title('How this is worked out')}${sums(html`
        ${incomes.map(({record, amount}) => row('income', record, amount))}
        ${bills.filter(bill => !bill.skipped).map(bill => row('budget', bill.budget, -bill.expected, bill.budget.category + (bill.due ? ', ' + shortDay(bill.due) : '')))}
        ${everyday.filter(line => !line.skipped).map(line => row('budget', line.budget, -line.limit, line.name, line.repays ? toRepay(book, pay) : undefined))}
        ${savings.filter(({amount}) => amount > 0).map(({record, amount}) => row('saving', record, -amount))}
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

/** What you have and owe just before a payday to come, and what makes the difference with the one before. */
function togetherSheet({book, now}, {pay: start}) {
    const ahead = allAhead(book, now), i = ahead.findIndex(one => one.pay.start === start), one = ahead[i], before = ahead[i - 1];
    const row = (name, amount) => amount !== 0 && plainRow(name, rand(amount)), [amount, word] = inAll(one.total);
    return html`${title('By ' + endOf(one.pay))}
        ${top(html`${headline(amount, word)}${lead('If you stick to your plan')}`)}
        ${one.cash < 0 && notice(`Your account is ${shortBy(one.cash)} short then, so this plan does not fit.`, true)}
        ${sums(html`${plainRow('On your account', rand(one.cash))}${row('Savings', one.saved)}${row('Credit card', -one.owed)}${total('Together', one.total)}`, 'What you have and owe')}
        ${sums(html`${plainRow(before ? 'By ' + endOf(before.pay) : 'Now', rand((before ?? allNow(book, now)).total))}
            ${row('Comes in', one.moneyIn)}${row('Bills', -one.bills)}${row('Budgets', -one.budgets)}${row('Bought from savings', -one.spent)}
            ${row('Interest you get', one.earned)}${row('Interest on your card', -one.charged)}${total('Together', one.total)}`, 'How you get there')}
        ${notice('Saving and paying off your card only move your money, so they are not in this sum.')}
        ${before && actions(html`<button type="button" class="quiet" data-go="${at('planning', {pay: start})}">Open the plan</button>`)}`;
}

// ---------- One day on the ruler ----------

function oneDay(c, {date}) {
    const {book, now} = c;
    const rows = book.rows.filter(row => row.date === date);
    const due = goingOff(book, now, date);
    return html`${title(day(date, book.today), date === book.pay.end && 'payday')}
        ${sums(due.map(bill => openLine(bill.name + (bill.due < book.today ? ', late' : ' goes off'), bill.left, bill.budget ? html`data-go="${at('category', {name: bill.budget.category})}"` : toMinimum(book.pay, bill))))}
        ${block(rows.map(row => anyPayment(c, row)))}
        ${!due.length && !rows.length && block(nothing(date > book.today ? 'Nothing planned.' : 'Nothing on this day.'))}`;
}

export const DRAWERS = {have, working, together: togetherSheet, day: oneDay, entry, part: partSheet, inside: insideSheet, payment: paymentSheet, budget: budgetSheet, 'pick-budget': pickBudget, regular: regularSheet, incomes, paydays, ...SAVINGS_DRAWERS, card: cardSheet, 'kept-card': keptForCard, 'paid-off': paidOffSheet, interest: interestSheet, minimum: minimumSheet, rename: renameSheet, import: importSheet, backup: backupSheet, rule: ruleSheet, start: startSheet, erase: eraseSheet};
