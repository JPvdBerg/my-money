// What a budget, a bill, your income or your savings are for one payday.
//
// All four are the same kind of record: an amount that comes back every payday. Something can
// be different just once, or from a payday on. The record itself remembers when:
//
//     amount:  90000                    as usual (perDay for a budget by the day)
//     later:   {'2030-05-24': 95000}    from this payday on
//     once:    {'2030-04-25': 40000}    only for the stretch that starts this day
//     starts:  ['2030-05-01']           this one time it starts later
//     skipped: ['2030-04-25']           left out this one time
//     begins, ends                      it only exists from, or until, this payday
//     only:    '2030-04-25'             it only exists for this one stretch
//
// A bill on a fixed day can fall twice in a long stretch. So for that kind once and skipped go
// by the month it falls in, '2030-04', and not by the payday.

import {monthOf} from './dates.js';
import {isIn} from './book.js';
import {same} from './rules.js';

export const kindOf = record => record.fixed ? 'bill' : record.perDay ? 'daily' : 'everyday';

const byMonth = record => Boolean(record.fixed && record.dueDay);
const isDay = key => key.length === 10;
const startsOf = record => record.starts ?? [record.startsOn].filter(Boolean);
const without = (entries, unwanted) => Object.fromEntries(Object.entries(entries ?? {}).filter(([key]) => !unwanted(key)));

/** Says of a saved key whether it is about this stretch, or about the bill due on this day. */
const about = (record, pay, due) => key => byMonth(record) ? due !== null && key === monthOf(due) : isDay(key) && isIn(pay, key);

/** What it usually is around this day: the last change before it, or what it always was. */
export function usualOn(record, date) {
    const changed = Object.keys(record.later ?? {}).filter(from => from <= date).sort().at(-1);
    return changed ? record.later[changed] : record.perDay ?? record.amount;
}

/**
 * What it is this one time.
 * once, from and skip are what is different; any is true if one of them is. usual is what it
 * would be without that, and amount is what counts.
 */
export function thisTime(record, pay, due = null) {
    const fits = about(record, pay, due);
    const found = Object.entries(record.once ?? {}).filter(([key]) => fits(key));
    const once = (found.find(([key]) => key === pay.start) ?? found.at(-1))?.[1] ?? null;
    const from = record.fixed ? null : startsOf(record).find(date => date > pay.start && isIn(pay, date)) ?? null;
    // Before there were days in this list, a month stood for the payday in it.
    const skip = (record.skipped ?? []).some(key => fits(key) || (!byMonth(record) && key === monthOf(pay.start)));
    const usual = usualOn(record, due ?? pay.start);
    return {once, from, skip, usual, amount: skip ? 0 : once ?? usual, any: once !== null || from !== null || skip};
}

/** The same record with something else for this one time. All other times stay as they were. */
export function withThisTime(record, pay, due, {once = null, from = null, skip = false}) {
    const fits = about(record, pay, due);
    const key = byMonth(record) ? monthOf(due) : pay.start;
    return {
        ...record,
        once: {...without(record.once, fits), ...(once === null ? {} : {[key]: once})},
        startsOn: null,
        starts: [...startsOf(record).filter(date => !isIn(pay, date)), ...(from ? [from] : [])],
        skipped: [...(record.skipped ?? []).filter(other => !fits(other) && (byMonth(record) || other !== monthOf(pay.start))), ...(skip ? [key] : [])],
    };
}

/**
 * The same record with another amount from this payday on. Earlier paydays keep what they had,
 * and so does a later one that you already gave its own amount.
 */
export function withAmountFrom(record, pay, amount) {
    const isNew = record.only || (record.begins && record.begins >= pay.start); // nothing before it to keep
    if (isNew) return {...record, amount, perDay: record.perDay ? amount : null, later: without(record.later, date => date <= pay.start)};
    const later = without(record.later, date => date === pay.start);
    return {...record, later: usualOn({...record, later}, pay.start) === amount ? later : {...later, [pay.start]: amount}};
}

/** When a payday moves, what you planned for it moves along. Without a new day it goes. */
export function withPaydayMoved(record, was, date = null) {
    const move = key => key === was ? date : key;
    const moveAll = entries => Object.fromEntries(Object.entries(entries ?? {}).map(([key, value]) => [move(key), value]).filter(([key]) => key));
    return {
        ...record, once: moveAll(record.once), skipped: (record.skipped ?? []).map(move).filter(Boolean), only: move(record.only ?? null),
        ...(date ? {later: moveAll(record.later), begins: move(record.begins ?? null), ends: move(record.ends ?? null)} : {}),
    };
}

/** True if this payday has something planned for it. */
export const isPlannedFor = (record, day) => day in (record.once ?? {}) || day in (record.later ?? {})
    || (record.skipped ?? []).includes(day) || [record.only, record.begins, record.ends].includes(day);

const exists = (record, pay) => record.only ? isIn(pay, record.only)
    : (!record.begins || record.begins < pay.end) && (!record.ends || record.ends > pay.start);

/**
 * The records that count in one stretch: never two with the same name, or your money would be
 * promised twice. One made only for this stretch goes first, and then the one that started
 * last. So a budget you planned for a payday takes over by itself when that day comes.
 */
export function activeIn(records, pay) {
    const active = records.filter(record => exists(record, pay));
    return active.filter(record => !active.some(other => other !== record && same(other.category, record.category) && goesBefore(other, record)));
}
function goesBefore(a, b) {
    if (Boolean(a.only) !== Boolean(b.only)) return Boolean(a.only);
    const [from, other] = [a.begins ?? '', b.begins ?? ''];
    return from !== other ? from > other : a.order !== b.order ? a.order > b.order : a.id > b.id;
}

/** The one of this name that you planned for a later payday, if there is none yet in this stretch. */
export function plannedLater(records, category, pay) {
    if (activeIn(records, pay).some(record => !record.only && same(record.category, category))) return null;
    return records.filter(record => !record.only && same(record.category, category) && record.begins >= pay.end)
        .sort((a, b) => a.begins < b.begins ? -1 : 1)[0] ?? null;
}

/** That one, but from this payday on. What you planned for later stays as you planned it. */
export function withEarlierStart(record, pay, amount) {
    const planned = usualOn(record, record.begins);
    return {...record, begins: pay.start, amount, perDay: record.perDay ? amount : null,
        later: {...record.later, ...(planned === amount ? {} : {[record.begins]: planned})}};
}
export const budgetsFor = (book, pay) => activeIn(book.budgets, pay);
export const incomesFor = (book, pay) => activeIn(book.incomes, pay);
