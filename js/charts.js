// Eight small charts in plain HTML and SVG. A chart library would be bigger than the whole
// rest of the app, and this has to open fast on a phone.

import {html} from './html.js';
import {about, rand, sum, whole} from './money.js';
import {addDays, addMonths, day, dayIn, daysBetween, monthLong, monthOf, shortDay, when} from './dates.js';
import {daysUntilPay, goingOff, inAndOut} from './engine.js';

/**
 * Money as one bar, cut into what it went to or is for. What is left over is in colour at the
 * end. If the parts come to more than there is, the part you don't have is striped red. The
 * rows under it say what the other colours are.
 *
 * One stacked bar and not a gauge or a pie: people compare lengths best, and in a test with
 * users of a pay app it was the picture that made overspending clearest.
 *
 * @param total how much there is to divide
 * @param parts a list of {kind, amount, href}. kind is its colour, see style.css
 * @param open  attributes for the drawer that a tap anywhere opens. Without it, every part has
 *        its own address
 */
export function moneyBar({total, parts, open = null}) {
    const have = Math.max(0, total);
    const shown = parts.filter(part => part.amount > 0);
    const used = sum(shown, part => part.amount);
    const all = Math.max(have, used) || 1;
    const width = amount => (amount * 100 / all).toFixed(2) + '%';
    const bar = html`<span class="money-bar">${shown.map(({kind, amount, href}) => open ? html`<i class="${kind}" data-bar="money ${kind}" style="width:${width(amount)}"></i>`
            : html`<a class="${kind}" href="${href}" tabindex="-1" aria-hidden="true" data-bar="money ${kind}" style="width:${width(amount)}"></a>`)}
            ${have > used && html`<i class="yours" data-bar="money yours" style="width:${width(have - used)}"></i>`}
            ${used > have && html`<b style="width:${width(used - have)}"></b>`}</span>`;
    return open ? html`<button type="button" class="money go" ${open} aria-label="How this is worked out">${bar}</button>` : html`<div class="money">${bar}</div>`;
}

/** What you have, and everything that already has a claim on it. */
export const claims = now => moneyBar({open: html`data-open="working"`, total: now.balance + now.added, parts: [
    {kind: 'bills', amount: now.billsTotal}, {kind: 'others', amount: now.toPassOn}, {kind: 'budgets', amount: now.setAside},
    {kind: 'card', amount: now.forCard}, {kind: 'savings', amount: now.forSavings}]});

const NUMBER_EVERY = 3; // days between two numbers, or they would touch on a small phone

/**
 * Like a ruler from payday to payday, with a mark for every day. Dark days are behind you,
 * the coloured one is today, and a long one has a bill. Drag along it and it tells you about
 * each day, see feel.js. Everything it says is also in a list somewhere, so screen readers can
 * skip this.
 */
export function ruler(book, now, arriving) {
    const days = daysUntilPay(book, now);
    const at = days.findIndex(day => day.when === 'today') * 100 / (days.length - 1);
    let last = -NUMBER_EVERY;
    return html`<div class="ruler ${arriving ? 'arriving' : ''}" aria-hidden="true">
        <div class="ruler-top">${at > 16 && html`<span>${shortDay(book.pay.start)}</span>`}
            ${at < 80 && html`<span class="now" style="left:clamp(1.3rem, ${at}%, 100% - 1.3rem)">Today</span>`}<span class="end">${shortDay(book.pay.end)}</span><button type="button" class="readout" data-open="day" tabindex="-1"></button></div>
        <div class="ticks">${days.map((day, i) => {
            const numbered = day.due && i - last >= NUMBER_EVERY && i < days.length - 1;
            if (numbered) last = i;
            return html`<i class="${day.when} ${day.due ? 'due' : ''} ${day.payday ? 'payday' : ''}" style="--i:${i}" data-date="${day.date}" data-say="${say(book, now, day)}">${numbered && html`<b>${Number(day.date.slice(8))}</b>`}</i>`;
        })}</div></div>`;
}

/** What the ruler says about one day. */
function say(book, now, {date, when: time}) {
    const tell = text => day(date, book.today) + ', ' + text;
    if (date === book.pay.end) return tell('payday');
    const bills = goingOff(book, now, date);
    if (bills.length) return tell(bills.map(bill => bill.name + ' ' + about(bill.left)).join(' and '));
    if (time === 'coming') return tell(when(date, book.today));
    const spent = inAndOut(book.parts.filter(row => row.date === date && book.counts(row))).moneyOut;
    if (spent) return tell(about(spent) + ' spent');
    return tell(time === 'today' ? 'today' : date <= now.statementDate ? 'nothing spent' : 'nothing added');
}

/** R850, R1.2k or R29k */
const short = cents => cents >= 99950 ? 'R' + (cents / 100000).toFixed(cents >= 995000 ? 0 : 1).replace('.0', '') + 'k' : about(cents);

/**
 * One or two bars for every stretch between paydays. A tap on it opens that stretch. With two
 * bars the number is the first.
 * @param history a list of {pay, values}
 * @param linkTo  gets the payday, and returns the address
 */
export function bars(history, selected, linkTo, names = null) {
    const most = Math.max(1, ...history.flatMap(h => h.values));
    const says = values => values.map((value, i) => (names ? names[i] + ' ' : '') + rand(value)).join(', ');
    return html`<div class="bars">${history.map(({pay, values}) => html`
        <a href="${linkTo(pay)}" data-replace aria-current="${pay === selected ? 'true' : 'false'}" aria-label="${shortDay(pay.start)}: ${says(values)}">
            <b>${short(values[0])}</b><span class="columns ${names ? 'two' : ''}">${values.map(value => html`<i style="height:${value * 100 / most}%"></i>`)}</span>
            <span>${shortDay(pay.start)}</span></a>`)}</div>
        ${names && html`<p class="key"><i></i>${names[0]} <i></i>${names[1]}</p>`}`;
}

const NAMED = 6; // more columns than this are too narrow to say something about each
const MOST = 24; // and this many are enough to see how it goes down

/**
 * What a bar says when you press it, see feel.js: its day, what there is then, and what that is made of.
 * It is in a template, so it is not on the page until then. The rows under the chart say the same.
 */
const more = (name, amount, rows = []) => html`<template><b>${name}</b><b>${amount}</b>${rows.map(([part, cents]) => cents !== 0 && html`<span>${part}</span><span>${rand(cents)}</span>`)}</template>`;

/** "24 Jun", and with the year if that is far away. */
const dayOf = (date, today) => date === today ? 'Today' : shortDay(date) + (daysBetween(today, date) < 300 ? '' : ' ' + date.slice(0, 4));

/**
 * What you owe on your card, payday by payday, like a staircase. The coloured slice on top goes
 * off that day, and what is under it is still left. The rows under it say the same in words.
 * @param steps see cardAhead() in card.js
 */
export function stairs(owed, steps, today) {
    const few = steps.length <= NAMED, every = Math.ceil(steps.length / MOST);
    // A plan that never gets there would go on for fifty years. The first part says enough.
    const shown = few ? steps : steps.at(-1).owed ? steps.slice(0, MOST) : steps.filter((_, i) => i % every === every - 1 || i === steps.length - 1);
    const most = Math.max(owed, ...shown.map(step => step.owed + step.amount));
    const nameOf = date => date === today ? 'Today' : daysBetween(today, date) < 300 ? shortDay(date) : monthLong(monthOf(date));
    const column = (left, slice, date) => html`<span>${few && html`<b>${short(left)}</b>`}<span class="columns"><span class="stack" style="height:${(left + slice) * 100 / most}%">${
        slice > 0 && html`<i class="slice" style="height:${slice * 100 / (left + slice)}%"></i>`}<i></i></span></span>${few && html`<span>${date ? nameOf(date) : 'Now'}</span>`}${
        more(date ? dayOf(date, today) : 'Now', left ? rand(left) + ' owed' : 'Paid off', [['You pay', slice]])}</span>`;
    return html`<figure class="stairs" role="img" aria-label="What you owe, going down at every payday"><div class="bars">${column(owed, 0, null)}${shown.map(step => column(step.owed, step.amount, step.date))}</div>
        ${!few && html`<figcaption><span>Now</span><span>${nameOf(shown.at(-1).date)}</span></figcaption>`}</figure>`;
}

const COLUMNS = 12; // besides the one for now

/**
 * What you will have in your savings, month after month. The other colour on top is the interest from
 * now on: that part you did not put in yourself.
 * @param points see savingsLine() in savings.js
 */
export function growth(points, today, until) {
    const months = Math.max(1, Math.round(daysBetween(today, until) / 30.44)), every = Math.ceil(months / COLUMNS);
    const days = [today, ...Array.from({length: Math.ceil(months / every) - 1}, (_, i) => dayIn(addMonths(monthOf(today), (i + 1) * every), Number(today.slice(8)))).filter(date => date < until), until];
    const shown = days.map((date, i) => ({...(i ? points.findLast(point => point.date <= date) : points[0]), date}));
    const most = Math.max(1, ...shown.map(point => point.total)), start = points[0].total;
    const slice = ({total, interest}) => interest * 100 >= most ? Math.min(total, interest) : 0; // less than that you can't see
    const column = (point, i) => { const {date, total, put, interest, spent} = point, part = slice(point); return html`<span><span class="columns"><span class="stack" style="height:${total * 100 / most}%">${
        part > 0 && html`<i class="slice" style="height:${part * 100 / total}%"></i>`}<i></i></span></span>${
        more(i ? dayOf(date, today) : 'Now', rand(total), i ? [['Put in', start + put], ['Interest', interest], ['Bought', -spent]] : [])}</span>`; };
    return html`<figure class="stairs growth" role="img" aria-label="From ${whole(shown[0].total)} now to ${whole(shown.at(-1).total)} on ${day(until, today)}"><div class="bars">${shown.map(column)}</div>
        <figcaption><span>Now</span><span>${daysBetween(today, until) < 300 ? shortDay(until) : monthLong(monthOf(until))}</span></figcaption>
        ${shown.some(slice) && html`<p class="key"><i></i>Put in <i></i>Interest</p>`}</figure>`;
}

/**
 * Everything you have minus what you owe, now and at every payday. Under the line you owe more than
 * you have, above it it is yours.
 * @param points a list of {name, total} and what that is made of: {cash, saved, owed}
 */
export function seesaw(points) {
    const totals = points.map(point => point.total), up = Math.max(0, ...totals), range = up + Math.max(0, ...totals.map(total => -total)) || 1;
    const part = amount => (amount * 100 / range).toFixed(1) + '%';
    return html`<figure class="stairs seesaw" role="img" aria-label="${points.map(({name, total}) => name + ' ' + about(total)).join(', ')}"><div class="bars">${points.map(({name, says = name, total, cash, saved, owed}) => html`
        <span><b>${total < 0 && '-'}${short(Math.abs(total))}</b><span class="columns"><i class="${total < 0 ? 'under' : ''}" style="top:${part(up - Math.max(0, total))};height:${part(Math.abs(total))}"></i><u style="top:${part(up)}"></u></span>
            <span>${name}</span>${more(says, rand(total), [['On your account', cash], ['Savings', saved], ['Credit card', -owed]])}</span>`)}</div></figure>`;
}

const HIGH = 102; // how high the drawing below is, in its own units

/** What you spent so far next to the daily plan. */
export const pace = ({list, line, spent}) => twoLines(list, Math.max(line.limit, spent), 'What you spent next to the plan, day by day',
    [shortDay(line.from), `${whole(line.limit)} by ${shortDay(addDays(line.from, line.days))}`]);

/** The same, next to what you had spent last time. See nextToLast() in engine.js. */
export const race = ({list, is}) => twoLines(list, Math.max(1, is, list.at(-1).plan), 'What you spent next to last time, day by day',
    ['Payday', `${about(list.at(-1).plan)} last time, after ${list.length} days`]);

/** A thick line for what you spent, up to today, and a thin one to hold it against. list has a {soFar, plan} for every day. */
function twoLines(list, most, says, [left, right]) {
    const x = i => list.length === 1 ? 300 : i * 300 / (list.length - 1);
    const y = cents => 100 - cents * 94 / most;
    const spent = list.filter(day => day.soFar !== null).map((day, i) => [x(i), y(day.soFar)]);
    const [across, top] = spent.at(-1);
    return html`<figure class="pace"><div class="plot">
        <svg viewBox="0 0 300 ${HIGH}" preserveAspectRatio="none" role="img" aria-label="${says}">
            <polyline class="planned" points="${list.map((day, i) => x(i) + ',' + y(day.plan)).join(' ')}"/>
            <polyline class="spent" points="${spent.join(' ')}"/></svg>
        <span class="here" style="left:${across / 3}%;top:${top * 100 / HIGH}%"></span></div>
        <figcaption><span>${left}</span><span>${right}</span></figcaption></figure>`;
}
