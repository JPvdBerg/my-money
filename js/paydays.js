// When are you paid? You fill in the paydays you know. For the ones after that, the app works out a
// likely day from the ones it knows, so that you can plan further ahead than you are sure of.
//
// An estimate is never saved, and it always says "about". What you plan for it is saved under its
// date. When you say what the real day is, your plan moves along, see setPaydays() in changes.js.

import {addDays, addMonths, dayIn, daysBetween, monthOf, shortDay, weekday} from './dates.js';

const LOOK_BACK = 12;   // paydays: older ones say less about how it is now
const A_YEAR = 365;     // days: how far ahead there are estimates
const AT_MOST = 13;     // and this many, if you are paid every week
const SHORT = 20;       // days: with less than this between them you are not paid by the month
const APART = 20;       // days: two paydays by the month are never closer than this
const FAR_OFF = 7;      // days: further off than a week is just not right. December is often early

// ---------- Which day ----------

/** On a weekend you are paid on the Friday before it. */
const beforeWeekend = date => addDays(date, -({6: 1, 0: 2}[weekday(date)] ?? 0));
const onDay = day => month => beforeWeekend(dayIn(month, day));
/** Such as the last Friday up to and including the 25th. */
const onWeekday = (wanted, day) => month => { const last = dayIn(month, day); return addDays(last, -((weekday(last) - wanted + 7) % 7)); };

/** How many days a rule is off, over all these paydays together. */
const missedBy = (rule, dates) => dates.reduce((total, date) => total
    + Math.min(FAR_OFF, ...[-1, 0, 1].map(step => Math.abs(daysBetween(rule(addMonths(monthOf(date), step)), date)))), 0);

/** The ones that fit best. */
function best(rules, dates) {
    const scored = rules.map(rule => ({rule, missed: missedBy(rule, dates)})), least = Math.min(...scored.map(one => one.missed));
    return {missed: least, rules: scored.filter(one => one.missed === least).map(one => one.rule)};
}

/** The day of the month, or the weekday around that time, that fits the paydays you know best. */
function monthlyRule(dates) {
    const days = Array.from({length: 31}, (_, i) => i + 1), last = Number(dates.at(-1).slice(8));
    // As good as each other? Then the day it was the last time.
    const byDay = best(days.toSorted((a, b) => Math.abs(a - last) - Math.abs(b - last)).map(onDay), dates);
    if (!byDay.missed) return byDay.rules[0];
    const weekdays = [...new Set(dates.map(weekday))];
    const byWeekday = best(weekdays.flatMap(wanted => days.slice(6).map(day => onWeekday(wanted, day))), dates);
    return byWeekday.missed < byDay.missed ? byWeekday.rules[Math.floor((byWeekday.rules.length - 1) / 2)] : byDay.rules[0];
}

/**
 * How you are paid, going by the paydays you know.
 * after gives the likely payday after a day, and apart is about how many days are between two.
 */
function howPaid(known) {
    const dates = known.slice(-LOOK_BACK);
    if (!dates.length) return {apart: 30, after: date => dayIn(addMonths(monthOf(date), 1), Number(date.slice(8)))};
    const gaps = dates.slice(1).map((date, i) => daysBetween(dates[i], date)).sort((a, b) => a - b), usual = gaps[Math.floor(gaps.length / 2)];
    if (gaps.length > 1 && usual <= SHORT) return {apart: usual, after: date => addDays(date, usual)}; // every week, or every two
    const rule = monthlyRule(dates);
    return {apart: 30, after: date => [0, 1, 2].map(step => rule(addMonths(monthOf(date), step))).find(day => day > addDays(date, APART))};
}

// Everything that looks ahead asks this often, and the answer only depends on your list.
const remembered = new Map();
export function paidLike(known) {
    const key = known.slice(-LOOK_BACK).join();
    if (!remembered.has(key)) {
        const {apart, after} = howPaid(known), days = new Map();
        remembered.clear();
        remembered.set(key, {apart, after: date => days.get(date) ?? days.set(date, after(date)).get(date)});
    }
    return remembered.get(key);
}

/**
 * Your paydays with the estimates in between: {date, guessed}, oldest first. A month without a payday
 * gets one, and after the last one it goes on for a year.
 * @param known the days you are sure of, in order
 * @param from  the one from where a gap is filled. Before that nobody knows what is missing
 */
export function withEstimates(known, from, today) {
    if (!known.length) return [];
    const {apart, after} = paidLike(known), until = addDays(today, Math.min(A_YEAR, apart * AT_MOST));
    const list = known.filter(date => date <= from).map(date => ({date, guessed: false}));
    for (;;) {
        const {date} = list.at(-1), next = known.find(other => other > date), guess = after(date);
        const guessed = !next || next > addDays(guess, apart / 2);
        if (!next && guess > until) return list;
        list.push({date: guessed ? guess : next, guessed});
    }
}

// ---------- How it is written ----------

/** "21 May", or "about 21 May" if that is an estimate. */
export const startOf = pay => (pay.guessed ? 'about ' : '') + shortDay(pay.start);
export const endOf = pay => (pay.known ? '' : 'about ') + shortDay(pay.end);
export const stretch = pay => startOf(pay) + ' to ' + (pay.known || pay.guessed ? '' : 'about ') + shortDay(addDays(pay.end, -1));
