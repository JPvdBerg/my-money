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
//     shared:  ['Food']                 a budget that these categories use together with its own
//     inside:  true                     the shared ones are a part of it, so it keeps its own name
//     limits:  [{category, amount}]     no more than this of it, every payday, should go to that one
//
// A shared budget has one amount. What one category uses, the others can't. A limit is only there to
// warn you. No money is kept for it, or what is already gone would still be kept for the other one.
//
// A bill on a fixed day can fall twice in a long stretch. So for that kind once and skipped go
// by the month it falls in, '2030-04', and not by the payday.

import {monthOf} from './dates.js';
import {isIn} from './book.js';
import {same} from './rules.js';

export const kindOf = record => record.fixed ? 'bill' : record.perDay ? 'daily' : 'everyday';

/** The categories that use this budget: usually one. */
export const membersOf = record => [record.category, ...(record.shared ?? [])];
export const covers = (record, category) => membersOf(record).some(name => same(name, category));
export const isShared = record => membersOf(record).length > 1;
const overlap = (a, b) => membersOf(a).some(name => covers(b, name));
export const sameMembers = (a, b) => membersOf(a).length === membersOf(b).length && membersOf(a).every(name => covers(b, name));

/** "Fun", "Fun and Food", or "Fun, Food and Clothes". */
export const listOf = names => names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names.at(-1);
/** What you call a budget: by everything it is for, or by its own name if the others are only a part of it. */
export const namesIn = record => record.inside ? [record.category] : membersOf(record);
export const nameOf = record => listOf(namesIn(record));

/** The most of a budget that should go to one of its categories, or null if you never said. */
export const limitOf = (record, category) => (record.limits ?? []).find(one => same(one.category, category))?.amount ?? null;

const byMonth = record => Boolean(record.fixed && record.dueDay);
const isDay = key => key.length === 10;
export const startsOf = record => record.starts ?? [record.startsOn].filter(Boolean);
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
 * The records that count in one stretch: never two for the same category, or your money would
 * be promised twice. One made only for this stretch goes first, and then the one that started
 * last. So a budget you planned for a payday takes over by itself when that day comes.
 */
export function activeIn(records, pay) {
    const chosen = [];
    for (const record of records.filter(record => exists(record, pay)).sort((a, b) => goesBefore(a, b) ? -1 : 1)) {
        if (!chosen.some(other => overlap(other, record))) chosen.push(record);
    }
    return records.filter(record => chosen.includes(record));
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

/**
 * The budgets that have to make way for a shared one, because no category can have two. If it is
 * for one payday only, the others just wait until it is over.
 */
export const makesWay = (records, shared, pay) => !isShared(shared) ? [] : records.filter(record => record.id !== shared.id && overlap(record, shared)
    && (record.only ? shared.only ? isIn(pay, record.only) : record.only >= pay.start : !shared.only && !(record.ends <= pay.start)));

export const budgetsFor = (book, pay) => activeIn(book.budgets, pay);
export const incomesFor = (book, pay) => activeIn(book.incomes, pay);
