// The screens of your savings: the tab with all of them, the page of one, and what slides in for them.
// The sums are in savings.js. In the code one of your savings is a pot.
//
//   Savings   What do I have, and what will it become?   ->  one of them, what you have on any day
//   One       Will it be there in time?                  ->  what you will buy, its interest, its payments

import {html, icon, ICONS, webPage} from './html.js';
import {actions, add, amountInput, block, buttons, choose, dateInput, edit, field, fields, fold, foldRow, goRow, heading, headline, headlines, hidden, lead, notice, openRow, outRow, pill, plainRow, press, radio, rest, save, small, strip, sums, switcher, textInput, title, top, withWord} from './blocks.js';
import {about, floorRand, forInput, payment, rand, shortBy, sum, whole} from './money.js';
import {addDays, addMonths, day, dayIn, daysBetween, monthLong, monthOf, nth, shortDay} from './dates.js';
import {savedIn, usualSpending} from './engine.js';
import {startOf} from './paydays.js';
import {SAVINGS} from './rules.js';
import {growth} from './charts.js';
import {askBy, changeIn, earns, findPot, firstShort, goalDate, goalProgress, groupsOf, INTEREST, isTooEarly, neededFor, nextInterest, noticesDue, openPots, paymentsOf, rateOn, savedOn, savingAhead, savingsLine, savingsTotal, stepsOn, stillToBuy, takenOut, taxedInterest, taxFreeRoom, taxFreeYears, taxYearOf, UNTAXED, withoutDay} from './savings.js';
import {dayOrMonth, leftOrShort, link, paymentLine, plural, toCategory} from './pages.js';

const HORIZONS = [[6, 'In 6 months'], [12, 'In a year'], [24, 'In 2 years'], [60, 'In 5 years'], [120, 'In 10 years']];
const KINDS = {normal: 'Normal', notice: 'Notice', fixed: 'Fixed', 'tax-free': 'Tax-free'};
const SOON = 7; // days: from then on a notice you have to give is urgent

/** The same day of the month, this many months later. */
export const inMonths = (date, count) => dayIn(addMonths(monthOf(date), count), Number(date.slice(8)));

/** "June 2030" */
export const monthOfGoal = date => date === null ? 'No plan yet' : date === Infinity ? 'More than 100 years' : monthLong(monthOf(date));

const toPot = pot => link('pot', {id: pot.id});
const planFor = (book, pot) => html`data-open="budget" data-type="saving" data-id="${pot.id}" data-pay="${(book.coming[0] ?? book.pay).start}"`;

/** How far you are with your goals. name lets feel.js recognise the bar, so it can glide to its new length. */
const goalBar = (reached, target, name) => html`<div class="money goal" role="img" aria-label="${goalProgress({target, reached}).percent}% of ${whole(target)}"><span class="money-bar"><i class="yours" data-bar="goal ${name}" style="width:${Math.min(100, reached * 100 / target).toFixed(2)}%"></i></span></div>`;

/**
 * Your savings in different ways, and a tap shows the next one, like on Home: what you have now, what that is in a
 * year, what is left of it after everything you want to buy, and how much of it is interest. Two that are
 * the same number would only be a tap for nothing, so those are left out.
 * reached is how far your goals are then, for the bar under it.
 */
function standings({book, now}, pots, note, reachedNow) {
    const {pots: each, left, spent, interest, short} = savedOn(book, now, inMonths(book.today, 12), pots), saved = sum(pots, pot => pot.saved);
    const after = one => one.left - sum(withoutDay([one.pot]), item => item.amount); // what has no day yet, you can buy any day
    const lack = short + sum(each, one => Math.max(0, -after(one))), rest = sum(each, one => Math.max(0, after(one))), all = left + spent;
    const reached = amountOf => sum(each.filter(one => one.pot.target > 0), one => Math.max(0, Math.min(one.pot.target, amountOf(one))));
    return [{...leftOrShort(saved, '', 'saved'), note, reached: reachedNow},
        all !== saved && {...leftOrShort(all, '', 'saved'), note: 'in a year, if your plan holds', reached: reached(one => one.pot.reached - one.pot.saved + one.left + one.spent)},
        (lack > 0 || rest !== all) && {...leftOrShort(lack > 0 ? -lack : rest, 'short', 'left'), note: lack > 0 ? 'in a year, for what you buy' : 'in a year, after what you buy', reached: reached(after)},
        interest > 0 && {...leftOrShort(interest, '', 'interest'), note: 'in a year', reached: reached(one => one.interest)}].filter(Boolean);
}

// ---------- All of them ----------

export function goal(c) {
    const {book} = c, pots = openPots(book), closed = book.pots.filter(pot => pot.closed);
    if (!book.pots.length) {
        return top(html`<h1>Save for something</h1>${lead('A holiday, a new fridge, or a rainy day. Say what it is for and what is in it, and you see what it becomes.')}
            ${buttons(html`<button type="button" data-open="pot">Add savings</button>`)}`);
    }
    const {saved, goals, target, reached} = savingsTotal(book), since = savedIn(book, book.pay), planned = sum(pots, pot => pot.monthly);
    const how = !goals.length ? (pots.length > 1 ? 'all together' : 'so far') : reached >= target ? (goals.length === 1 ? 'You made it' : 'You reached all your goals')
        : `${reached === saved ? '' : whole(reached) + ' '}of ${whole(target)} for ${goals.length === 1 ? goals[0].name : `your ${goals.length} goals`}`;
    const all = standings(c, pots, how, reached);
    return html`<h1 class="hidden">Savings</h1>${strip(html`<span>${day(book.today)}</span>`, pill(html`data-open="entry" data-kind="move"`, 'Move money'))}
        ${top(html`${headlines(all, c.view, 'savings')}${goals.length > 0 && goalBar(all[c.view % all.length].reached, target, 'all')}`)}
        ${block(pots.map(pot => potLine(c, pot)), 'Your savings', add(html`data-open="pot"`, 'savings'))}
        ${pots.length > 0 && whatYouWillHave(c, pots)}
        ${block(html`${goRow(toCategory(SAVINGS), 'Since payday', '', withWord(about(Math.abs(since)), since < 0 ? 'taken out' : planned > 0 ? 'of ' + whole(planned) : 'saved'))}
            ${closed.length > 0 && foldRow('Closed', small(closed.length), closed.map(pot => goRow(toPot(pot), pot.name, '', whole(pot.saved))))}`)}`;
}

/** One of them, with its bar if there is a goal, and in a few words how it goes. */
function potLine({book, now}, pot) {
    const {name, saved, target, reached, spent} = pot, {text, over} = howItGoes(book, now, pot), rate = rateOn(pot, book.today, saved);
    const more = [reached > saved && about(spent) + ' spent', rate > 0 && rate + '% interest'].filter(Boolean).join(' \u00b7 ');
    return html`<a class="line" href="${toPot(pot)}"><span class="line-main">
        <span class="line-top"><span class="line-name">${name}</span><span class="line-amount">${target && reached === saved ? withWord(whole(saved), 'of ' + whole(target)) : whole(saved)}</span></span>
        ${target > 0 && html`<span class="meter"><span data-bar="pot ${pot.id}" style="width:${Math.min(100, reached * 100 / target).toFixed(2)}%"></span></span>`}
        <span class="line-note">${text && html`<span class="${over ? 'over' : ''}">${text}</span>`}${text && more && ' \u00b7 '}${more}</span></span></a>`;
}

/** Whether it will be there in time, as short as possible. */
function howItGoes(book, now, pot) {
    const {target, reached, by, keep} = pot, {today} = book;
    if (by && !keep && by < today) return {text: `Was for ${shortDay(by)}`, over: true};
    const short = firstShort(book, now, pot);
    if (short) return {text: `${shortBy(short.short)} short ${short.item ? 'for ' + short.item.text : 'on ' + dayOrMonth(book, short.date)}`, over: true};
    if (by && !keep) return {text: 'To spend by ' + dayOrMonth(book, by)};
    if (!target) return {text: keep ? 'To keep' : ''};
    if (reached >= target) return {text: 'You made it'};
    const date = goalDate(book, now, pot);
    return {text: date === null ? 'No plan yet' : date === Infinity ? 'Not with this plan' : 'There in ' + monthOfGoal(date)};
}

/** What your plan makes of it, for all of them or for one. */
function whatYouWillHave({book, now}, pots, id = null) {
    const {today} = book, year = inMonths(today, 12);
    const to = date => html`data-open="prospect" ${date && html`data-date="${date}"`} ${id && html`data-id="${id}"`}`;
    return block(html`${growth(savingsLine(book, now, year, pots), today, year)}
        ${HORIZONS.slice(0, 3).map(([months, name]) => { const date = inMonths(today, months); return openRow(to(date), name, '', whole(savedOn(book, now, date, pots).left)); })}
        ${openRow(to(''), 'On another day')}`, 'What you will have', '', 'If you put away and spend what you plan now.' + (withoutDay(pots).length ? ' What you will buy comes off once it has a day.' : ''));
}

// ---------- One of them ----------

export function pot(c) {
    const {book, now} = c, pot = findPot(book, c.params.id);
    if (!pot) return goal(c); // it is gone
    const {id, name, saved, target, reached, spent, keep, closed} = pot;
    const says = [reached > saved && `${whole(reached)} ${target ? '' : 'in all'}`, target > 0 && (reached >= target ? 'You made it' : 'of ' + whole(target)), reached > saved && `with the ${about(spent)} you spent`].filter(Boolean).join(' ');
    const all = closed ? [] : standings(c, [pot], says || (keep ? 'to keep' : 'so far'), reached);
    return html`${heading(c, name, edit(html`data-open="pot" data-id="${id}"`, 'these savings'))}
        ${top(html`${closed ? html`${headline(whole(saved), 'saved', 'yours')}${lead(`Closed since ${day(closed, book.today)}.`)}` : headlines(all, c.view, 'pot ' + id)}
            ${target > 0 && !closed && goalBar(all[c.view % all.length].reached, target, id)}
            ${buttons(closed ? press('reopen-pot', 'Open it again', html`data-id="${id}"`) : html`<button type="button" data-open="entry" data-kind="move" data-to="${id}">Add money</button>
                ${saved > 0 && html`<button type="button" class="quiet" data-open="entry" data-kind="out" data-from="${id}">Take money out</button>`}`)}`)}
        ${!closed && html`${toKnow(book, now, pot)}${keep ? [planOf(book, now, pot), toBuy(book, now, pot)] : [toBuy(book, now, pot), planOf(book, now, pot)]}${whatYouWillHave(c, [pot], id)}`}
        ${paymentsList(c, pot)}`;
}

/** What you have to do, or what your bank or SARS may not like. */
function toKnow(book, now, pot) {
    const {id, name} = pot, {today} = book;
    const ask = noticesDue(book, 365).find(one => one.pot.id === id);
    const early = takenOut(pot).find(({date}) => isTooEarly(pot, date));
    const year = pot.kind === 'tax-free' && taxFreeYears(book, now).find(({over}) => over > 0);
    return html`${ask && noticeToGive(ask, today)}
        ${early && notice(`${early.id === 'rest' ? 'You want to spend it' : `You want to buy ${early.text}`} on ${dayOrMonth(book, early.date)}, but ${name} is fixed until ${dayOrMonth(book, pot.until)}.`, true)}
        ${year && notice(`This plan puts ${whole(year.used + year.planned)} in tax-free savings in the tax year from ${shortDay(year.year)} ${year.year.slice(0, 4)}. SARS allows ${whole(year.limit)}, and you pay 40% tax on the rest.`, true)}`;
}

/** With a notice account you have to ask for your money long before you need it. Also on Home when it is almost time. */
export const noticeToGive = ({pot, item, date}, today) => notice(`${pot.name}: ${date < today ? 'you should have given notice on ' + shortDay(date) : 'give your bank notice by ' + day(date, today)}, ${item.id === 'rest' ? 'to spend it' : `for ${item.text}`} on ${shortDay(item.date)}.`,
    daysBetween(today, date) <= SOON, pill(html`data-do="gave-notice" data-pot="${pot.id}" data-id="${item.id}"`, 'I did'));

/** What you put away, when you are there, and what it earns. If your paydays are not all the same you see each of them. */
function planOf(book, now, pot) {
    const {id, target, reached, by, keep} = pot, {steps, then} = savingAhead(book, pot);
    const later = pot.usually !== pot.monthly && book.coming[0], date = target > reached ? goalDate(book, now, pot) : null;
    const step = ({pay, amount, skip}) => openRow(html`data-open="budget" data-type="saving" data-id="${id}" data-pay="${pay.start}"`, pay.guessed ? 'About ' + shortDay(pay.start) : shortDay(pay.start), '', skip ? small('Left out') : about(amount));
    const inTime = by && !keep && target > reached && date !== null && date <= by, needed = by && !inTime ? neededFor(book, now, pot) : 0;
    return html`${steps.length > 0 && block(html`${fold(steps.map(step))}${openRow(planFor(book, {id}), 'Every payday after that', '', about(then))}`, 'What you plan to save')}
        ${block(html`${!steps.length && openRow(planFor(book, pot), 'Every payday', later && 'From ' + startOf(later), then ? about(then) : small('Nothing yet'))}
            ${target > reached && openRow(html`data-open="finish" data-id="${id}"`, by && !keep ? 'To spend by ' + dayOrMonth(book, by) : 'There by',
                by && !keep && (inTime ? 'There in ' + monthOfGoal(date) : needed ? `Takes ${whole(needed)} every payday` : 'No payday before it'),
                !by || keep ? (date ? monthOfGoal(date) : small(steps.length ? 'Not with this plan' : 'No plan yet')) : inTime ? small('In time') : html`<span class="over">Too late</span>`)}
            ${earns(pot, book.today) || pot.interest ? openRow(html`data-open="pot-interest" data-id="${id}"`, 'Interest', accountOf(book, pot) + whatItEarns(book, pot), withWord(about(pot.interest), 'so far'))
                : openRow(html`data-open="pot" data-id="${id}" data-at="rate"`, 'Interest', '', small('Set the rate'))}`)}`;
}

/** "4% a year", and what it becomes: "4% a year, 5% from R30 000" */
function whatItEarns({today}, pot) {
    const up = stepsOn(pot, today).find(step => step.from > pot.saved);
    return `${rateOn(pot, today, pot.saved)}% a year${up ? `, ${up.rate}% from ${whole(up.from)}` : ''}`;
}

/** "32 days notice, " */
const accountOf = (book, {kind, notice: days, until}) => kind === 'notice' ? `${days} days notice, ` : kind === 'fixed' ? `Fixed until ${dayOrMonth(book, until)}, ` : kind === 'tax-free' ? 'Tax-free, ' : '';

/** What you will buy from it, and what that leaves of your goal. Things that belong together are behind one row. */
function toBuy(book, now, pot) {
    const {items: open, cost, leaves} = stillToBuy(pot), short = firstShort(book, now, pot), line = item => toBuyLine(book, pot, item, short);
    const groups = groupsOf(pot).map(name => {
        const all = pot.spends.filter(item => item.group === name), left = all.filter(item => !item.bought), done = all.filter(item => item.bought);
        const count = left.length && done.length ? `${done.length} of ${all.length} bought` : plural(all.length, 'thing');
        return foldRow(name, left.length ? about(sum(left, item => item.amount)) : small('All bought'), [...left, ...done].map(line), '', '',
            short?.item?.group === name ? html`${count} \u00b7 <span class="over">${shortBy(short.short)} short</span>` : count);
    });
    const [loose, done] = [open, pot.spends.filter(item => item.bought)].map(items => items.filter(item => !item.group).map(line));
    const fits = leaves !== null && (leaves < 0 ? html`<span class="over">That is ${shortBy(leaves)} more than your goal.</span>` : `That leaves ${whole(leaves)} of your goal.`);
    return block(html`${groups}${fold(loose, 5, 'more to buy')}${done.length > 0 && (open.length || groups.length ? rest(`Show ${done.length} bought`, done) : done)}`,
        'What you will buy', add(html`data-open="spend" data-pot="${pot.id}"`, 'something you will buy'),
        !pot.spends.length ? 'Make a list of it, with what it costs.' : (open.length > 1 || leaves < 0) && html`${plural(open.length, 'thing')} for ${about(cost)}. ${fits}`);
}

/** One of them. The circle is to say that you bought it, the rest of the row opens it. */
function toBuyLine(book, pot, item, short) {
    const {today} = book, {id, text, note, bought, date, asked} = item, ask = !bought && date && askBy(pot, date);
    const when = bought ? 'Bought on ' + shortDay(bought.date) : date && (date < today ? 'Was for ' + shortDay(date) : dayOrMonth(book, date));
    const says = [note, when, ask && (asked ? 'notice given' : 'give notice by ' + shortDay(ask))].filter(Boolean).join(' \u00b7 ');
    return html`<div class="line bill ${bought ? 'done' : ''}">
        <button type="button" class="tick-box" ${bought ? html`disabled` : html`data-open="entry" data-kind="out" data-from="${pot.id}" data-plan="${id}"`} aria-label="${text}: ${bought ? 'bought' : 'I bought this'}">${icon(ICONS.tick)}</button>
        ${openRow(bought ? html`data-open="${bought.typed ? 'entry' : 'payment'}" data-id="${bought.id}"` : html`data-open="spend" data-pot="${pot.id}" data-id="${id}"`, text,
            short?.item?.id === id ? html`${says} \u00b7 <span class="over">${shortBy(short.short)} short</span>` : says, about(bought ? -bought.amount : item.amount))}</div>`;
}

/** Everything that went in or out, also the interest that the app worked out itself. */
function paymentsList(c, pot) {
    const rows = paymentsOf(c.book, pot).map(row => ({date: row.date, line: paymentLine(c, row, day(row.date, c.book.today), changeIn(pot, row) || row.amount)}));
    const added = pot.added.map(({date, amount}) => ({date, line: openRow(html`data-open="pot-interest" data-id="${pot.id}"`, INTEREST, day(date, c.book.today) + ' \u00b7 worked out by the app', html`<span class="money-in">${payment(amount)}</span>`)}));
    const all = [...rows, ...added].sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
    return all.length > 0 && block(fold(all.map(one => one.line)), 'Payments');
}

// ---------- What slides in ----------

/** New savings, or everything there is to change about them. */
function potSheet({book}, {id}) {
    const pot = findPot(book, id), next = book.coming[0], {today} = book, kind = pot?.kind ?? 'normal';
    const amount = value => value ? forInput(value) : '';
    const rate = pot ? rateOn(pot, today) : 0, steps = pot ? stepsOn(pot, today) : [], empty = Array(Math.max(1, 3 - steps.length)).fill({});
    return html`${title(pot ? pot.name : 'New savings')}<form class="form" data-form="pot">${hidden({id: pot?.id})}
        ${fields(html`${field('What is it for?', textInput('name', pot?.name ?? '', html`maxlength="40" placeholder="like Holiday" required`))}
            ${field('In it now (R)', amountInput('saved', pot ? forInput(pot.saved) : ''), pot ? 'Does your bank say something else? Fill that in, and it counts on from there.' : '')}`)}
        ${fields(html`${switcher('What will you do with it?', 'keep', [['no', 'To spend'], ['yes', 'To keep']], pot?.keep ? 'yes' : 'no')}
            ${field('Your goal (R)', amountInput('target', amount(pot?.target)), 'Leave it empty if there is none.')}
            ${field('Spend it by', dateInput('by', pot?.by, html`min="${addDays(today, 1)}"`), 'Then it goes off what you will have.', 'only-spend')}
            ${!pot && field('Put away every payday (R)', amountInput('monthly', ''))}
            ${!pot && next && choose('Starting', html`${radio('starts', 'now', 'Now', daysBetween(book.pay.start, today) <= 3)}${radio('starts', 'later', 'From ' + startOf(next), daysBetween(book.pay.start, today) > 3)}`)}`)}
        ${fields(html`${choose('Kind', Object.entries(KINDS).map(([value, name]) => radio('kind', value, name, value === kind)), {quiet: true})}
            ${field('Days of notice', html`<input type="number" name="notice" min="1" max="365" inputmode="numeric" value="${pot?.notice ?? 32}">`, 'How long before you need it you have to tell your bank.', 'only-notice')}
            ${field('Free on', dateInput('until', pot?.until), 'Until that day your money stays in.', 'only-fixed')}
            ${field('Put in since 1 March (R)', amountInput('putIn', ''), `In all your tax-free savings you may put ${whole(taxFreeRoom(taxYearOf(book.today)))} in a tax year. Empty counts what the app knows.`, 'only-tax-free')}
            ${field('Interest a year (%)', html`<input type="text" inputmode="decimal" name="rate" value="${rate || ''}" placeholder="0" autocomplete="off">`, 'The nominal rate, like 7.5. It is on your statement or your bank\u2019s page.')}
            ${field('Added on day', html`<input type="number" name="interestDay" min="1" max="31" inputmode="numeric" value="${pot?.interestDay ?? 1}">`, 'The day of every month that your bank adds it, also the months before.')}`, '', 'Account and interest')}
        ${block(foldRow('A higher rate for more', steps.length ? small(plural(steps.length, 'step')) : '', html`<div class="fields">
            <div class="pairs"><span>From (R)</span><span>Interest a year (%)</span>${[...steps, ...empty].map((step, i) => html`${amountInput('stepFrom', forInput(step.from), html`aria-label="Step ${i + 1}, from how much"`)}
                <input type="text" inputmode="decimal" name="stepRate" value="${step.rate ?? ''}" placeholder="0" autocomplete="off" aria-label="Step ${i + 1}, interest a year">`)}</div>
            <p class="hint">From that amount on, the rate counts for everything in it.</p></div>`))}
        ${pot && html`<div class="block fields" data-new-rate hidden>${choose('Since when is that the interest?', html`${radio('always', 'no', 'From today', true)}${radio('always', 'yes', 'It always was', false)}`)}</div>`}
        ${actions(html`${pot && html`<button type="button" class="danger" data-open="close-pot" data-id="${id}">Close it</button>`}${save()}`)}</form>`;
}

/** Before savings can be closed, the money has to go somewhere. */
function closeSheet({book}, {id}) {
    const pot = findPot(book, id), {name, saved} = pot, isUnused = !paymentsOf(book, pot).length;
    return html`${title('Close ' + name)}
        ${saved > 0 ? html`${top(html`${headline(whole(saved), 'in it')}${lead('Move it to somewhere else first, or say that it is empty already.')}`)}` : notice('It goes out of your totals and your plan. What happened with it stays, and you can open it again.')}
        ${isUnused && notice('There are no payments with it, so you can also delete it.')}
        ${actions(html`${isUnused && press('remove-pot', 'Delete it', html`data-id="${id}"`, 'danger')}
            ${saved > 0 ? html`${press('empty-pot', 'It is empty', html`data-id="${id}"`)}<button type="button" data-open="entry" data-kind="move" data-from="${id}" data-amount="${saved}">Move it out</button>`
                : press('close-pot', 'Close it', html`data-id="${id}"`, '')}`)}`;
}

/** Something you are going to buy from it. Its name and price are enough, the rest can come later. */
function spendSheet({book}, {pot: potId, id}) {
    const pot = findPot(book, potId), item = pot.spends.find(one => one.id === id), {today} = book, ask = item?.date && askBy(pot, item.date);
    const shop = item?.url && webPage(item.url);
    return html`${title(item ? item.text : 'What will you buy?', 'from ' + pot.name)}
        ${shop && block(outRow(shop.href, 'See it in the shop', shop.hostname.replace(/^www\./, '')))}
        <form class="form" data-form="spend">${hidden({pot: potId, id})}
        ${fields(html`${field('What is it?', textInput('text', item?.text ?? '', html`maxlength="60" placeholder="like Couch" required`))}
            ${field('What does it cost? (R)', amountInput('amount', forInput(item?.amount), 'required'))}
            ${field('Description', textInput('note', item?.note ?? '', html`maxlength="140" placeholder="like Green, 2 metres wide"`))}`)}
        ${fields(html`${field('Link', textInput('url', item?.url ?? '', html`inputmode="url" autocapitalize="off" spellcheck="false" placeholder="https://"`), 'The page of the shop, to find it again.')}
            ${field('Group', textInput('group', item?.group ?? '', html`list="groups" maxlength="40" placeholder="like Garden"`), 'Things in the same group stay together.')}
            <datalist id="groups">${groupsOf(pot).map(name => html`<option value="${name}"></option>`)}</datalist>
            ${field('When?', dateInput('date', item ? item.date : pot.keep ? '' : pot.by, html`min="${today}"`), 'With a day it comes off what you will have.')}`, '', 'Only if you want')}
        ${ask && !item.asked && notice(`${pot.name} needs ${pot.notice} days of notice, so tell your bank by ${day(ask, today)}.`, ask < today, pill(html`data-do="gave-notice" data-pot="${potId}" data-id="${id}"`, 'I did'))}
        ${actions(html`${item && press('remove-spend', 'Delete', html`data-pot="${potId}" data-id="${id}"`, 'danger')}${save()}`)}</form>`;
}

/** What you will have on a day, and what it is made of. Pick another day and it is worked out again. */
function prospectSheet(c, {id, date = ''}) {
    const {book} = c, {today} = book, days = HORIZONS.map(([months, name]) => [inMonths(today, months), name]);
    const isListed = days.some(([other]) => other === date), first = date || days[1][0];
    return html`${title('What you will have', id && findPot(book, id).name)}
        <form class="form prospect">${hidden({pot: id})}
            ${fields(html`<fieldset><legend class="hidden">When?</legend><div class="chips when">${days.map(([other, name]) => radio('horizon', other, name, other === date))}${radio('horizon', 'other', 'Another day', !isListed)}</div>
                <label class="other-day"><span class="hidden">Which day</span>${dateInput('until', first, html`min="${addDays(today, 1)}"`)}</label></fieldset>`)}
            <div class="group" id="prospect">${prospect(c, id, first)}</div></form>`;
}

export function prospect({book, now}, id, date) {
    const pots = id ? [findPot(book, id)] : openPots(book), {today} = book;
    if (!(date > today)) return notice('Choose a day that still has to come.');
    const {pots: each, put, interest, spent, short, left} = savedOn(book, now, date, pots), taxed = !id && taxedInterest(book, now, date), undated = withoutDay(pots);
    const row = (name, amount) => amount !== 0 && plainRow(name, rand(amount));
    return html`${top(html`${headline(whole(left), 'saved', 'yours')}${lead(day(date, today))}${growth(savingsLine(book, now, date, pots), today, date)}`)}
        ${sums(html`${plainRow('In it now', rand(sum(pots, pot => pot.saved)))}${row('You put away', put)}${row('Interest', interest)}${row('You spend', -spent)}${plainRow('Together', rand(left), 'sum')}`)}
        ${each.length > 1 && block(each.map(one => openRow(html`data-open="prospect" data-id="${one.pot.id}" data-date="${date}"`, one.pot.name, '', whole(one.left))), 'In each')}
        ${short > 0 && notice(`Before that day you are ${shortBy(short)} short for what you plan to buy.`, true)}
        ${undated.length > 0 && notice(`${plural(undated.length, 'thing')} you will buy did not come off, because there is no day yet: ${about(sum(undated, item => item.amount))}.`)}
        ${taxed && notice(`In the tax year from ${shortDay(taxed.year)} ${taxed.year.slice(0, 4)} you earn more than ${whole(UNTAXED)} interest. Above that you pay tax, and that is not taken off here.`)}
        ${interest > 0 && notice('With the interest rates of today. Your bank can change those.')}`;
}

/** When you get there, and a slider to see what more or less would do. */
function finishSheet(c, {id}) {
    const {book, now} = c, pot = findPot(book, id), {remaining} = goalProgress(pot), {leftOver} = usualSpending(book);
    const needed = pot.keep ? null : neededFor(book, now, pot);
    return html`${title('When you get there', pot.name)}
        <form class="form what-if" data-form="what-if">${hidden({pot: id})}
            ${top(html`<p class="lead" id="finish">${finish(c, pot, pot.usually)}</p>
                <input type="range" name="monthly" min="250" step="250" max="${Math.max(10000, pot.usually / 50)}" value="${pot.usually / 100 || 1000}" aria-label="What if I saved this much every payday">`)}
            ${needed > 0 && needed !== pot.usually && notice(`To have it by ${dayOrMonth(book, pot.by)} it takes ${whole(needed)} every payday.`, false, pill(html`data-do="save-needed" data-pot="${id}"`, 'Plan that'))}
            ${notice(`${whole(remaining)} to go.${leftOver !== null && leftOver < pot.usually ? (leftOver > 0 ? ` Lately only about ${whole(leftOver)} was left at payday.` : ' Lately nothing was left at payday.') : ''}`)}
            ${actions(html`<button type="submit" hidden>Make this my plan</button>`)}</form>`;
}

/** "June 2030 at R3 000 every payday". The slider asks for this again. */
export function finish({book, now}, pot, monthly) {
    if (monthly <= 0) return html`Move the slider to see when.`;
    const after = savingAhead(book, pot).steps.at(-1);
    return html`<strong>${monthOfGoal(goalDate(book, now, pot, monthly))}</strong> at ${whole(monthly)} every payday${after && ' after ' + startOf(after.pay)}, ${about(monthly * 12 / 365)} a day`;
}

/** What it earned, what it earns now, and how to say what your bank really gave you. */
function interestSheet({book, now}, {id}) {
    const pot = findPot(book, id), {today} = book, rate = rateOn(pot, today, pot.saved), steps = stepsOn(pot, today), coming = nextInterest(pot, today);
    const next = pot.told.has(coming) ? nextInterest(pot, coming) : coming; // that one you typed in already
    const soon = savedOn(book, now, next, [pot]).interest, year = pot.kind === 'tax-free' && taxFreeYears(book, now)[0];
    return html`${title('Interest', pot.name)}
        ${top(headline(about(pot.interest), 'so far', 'yours'))}
        ${earns(pot, today) && sums(html`${plainRow('Every day now', rand(Math.round(pot.saved * rate / 36500)))}${plainRow('Added on ' + shortDay(next), rand(soon))}
            ${plainRow('In the next year', rand(savedOn(book, now, inMonths(today, 12), [pot]).interest))}`)}
        ${steps.length > 0 && sums(html`<p class="intro">It counts for everything in it, and not only for the part above.</p>${plainRow('Up to ' + whole(steps[0].from), rateOn(pot, today) + '%')}
            ${steps.map(step => plainRow('From ' + whole(step.from), step.rate + '%'))}`, 'A higher rate for more')}
        ${notice(earns(pot, today) ? `Worked out ${steps.length ? '' : `at ${rate}% a year, `}every day, and added on the ${nth(pot.interestDay)} of the month.` : pot.until && pot.until <= today ? `It was fixed until ${shortDay(pot.until)}. Say what it earns now.` : 'It earns nothing now.')}
        ${notice('What your bank gave you is always right. Type it in, and it takes the place of what the app worked out.', false, pill(html`data-open="entry" data-kind="in" data-into="${id}" data-source="${INTEREST}"`, 'Type it in'))}
        ${year && notice(`Tax-free savings: you put in ${whole(year.used)} of the ${whole(year.limit)} that SARS allows in this tax year.`)}
        ${actions(html`<button type="button" class="quiet" data-open="pot" data-id="${id}" data-at="rate">Change it</button>`)}`;
}

/** The money that you planned to put away before payday, and did not yet. */
function keptForSavings({book, now}) {
    const [first, ...others] = now.savings;
    return html`${title('Kept for savings')}
        ${top(html`${headline(whole(now.forSavings), 'kept')}${lead('You still plan to put this away before payday. Not this time? Leave it out below.')}`)}
        ${block(now.savings.map(({pot, left}) => openRow(html`data-open="budget" data-type="saving" data-id="${pot.id}" data-pay="${book.pay.start}" data-scope="once"`,
            pot.name, left < pot.monthly ? `Of the ${whole(pot.monthly)} you planned` : '', about(left))))}
        ${first && actions(html`<button type="button" data-open="entry" data-kind="move" data-to="${first.pot.id}" data-amount="${first.left}">${others.length ? 'Move money to ' + first.pot.name : 'Move it now'}</button>`)}`;
}

export const SAVINGS_DRAWERS = {pot: potSheet, 'close-pot': closeSheet, spend: spendSheet, prospect: prospectSheet, finish: finishSheet, 'pot-interest': interestSheet, 'kept-savings': keptForSavings};
