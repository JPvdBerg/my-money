// Dates are plain text: a day is "2026-06-12", a month is "2026-06". Text like that sorts
// correctly by itself. We never use toISOString(): that gives the date in London, which in
// South Africa is still yesterday until two in the morning.

const DAY = 24 * 60 * 60 * 1000;
const HALF_A_YEAR = 183;

const two = number => String(number).padStart(2, '0');

/** A day as a number of milliseconds, so that we can count with it. */
function toNumber(date) {
    const [year, month, day] = date.split('-').map(Number);
    return Date.UTC(year, month - 1, day);
}

function toText(number) {
    const date = new Date(number);
    return date.getUTCFullYear() + '-' + two(date.getUTCMonth() + 1) + '-' + two(date.getUTCDate());
}

/** Today, on this phone or computer. */
export function today() {
    const now = new Date();
    return now.getFullYear() + '-' + two(now.getMonth() + 1) + '-' + two(now.getDate());
}

export const addDays = (date, days) => toText(toNumber(date) + days * DAY);
export const daysBetween = (from, to) => Math.round((toNumber(to) - toNumber(from)) / DAY);
export const monthOf = date => date.slice(0, 7);
/** 0 is Sunday, 6 is Saturday. */
export const weekday = date => new Date(toNumber(date)).getUTCDay();

export function addMonths(month, count) {
    const [year, number] = month.split('-').map(Number);
    const total = year * 12 + number - 1 + count;
    return Math.floor(total / 12) + '-' + two(total % 12 + 1);
}

export function lengthOfMonth(month) {
    return daysBetween(month + '-01', addMonths(month, 1) + '-01');
}

/** Day 31 becomes the last day in shorter months. */
export const dayIn = (month, day) => month + '-' + two(Math.min(day, lengthOfMonth(month)));

/** False for something like 2026-02-31. */
export const isRealDate = date => /^\d{4}-\d\d-\d\d$/.test(date) && toText(toNumber(date)) === date;

// ---------- How dates are written ----------

/** "1st", "20th", "23rd" */
export const nth = number => number + (number % 100 > 10 && number % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][number % 10] ?? 'th');

// Making a formatter is slow and using it is fast, so every kind is made once and kept.
const formatters = new Map();
function formatter(options) {
    const kind = JSON.stringify(options);
    if (!formatters.has(kind)) formatters.set(kind, new Intl.DateTimeFormat('en-GB', {...options, timeZone: 'UTC'}));
    return formatters.get(kind);
}

function write(date, options) {
    return formatter(options)
        .formatToParts(new Date(toNumber(date)))
        .filter(part => part.type !== 'literal')
        // Some browsers write "Sept", most write "Sep".
        .map(part => part.type === 'month' && options.month === 'short' ? part.value.slice(0, 3) : part.value)
        .join(' ');
}

/** Fri 12 Jun, with the year only if it is more than half a year away. */
export function day(date, from = today()) {
    const far = Math.abs(daysBetween(from, date)) >= HALF_A_YEAR;
    return write(date, {weekday: 'short', day: 'numeric', month: 'short', ...(far ? {year: 'numeric'} : {})});
}

/** 12 Jun */
export const shortDay = date => write(date, {day: 'numeric', month: 'short'});
/** Jun */
export const monthShort = date => write(date, {month: 'short'});
/** June 2026 */
export const monthLong = month => write(month + '-01', {month: 'long', year: 'numeric'});

/** today, tomorrow, in 5 days, 3 days ago */
export function when(date, from = today()) {
    const days = daysBetween(from, date);
    if (days === 0) return 'today';
    if (days === 1) return 'tomorrow';
    if (days === -1) return 'yesterday';
    return days > 0 ? 'in ' + days + ' days' : -days + ' days ago';
}

/** "4 Jun, 5 Jul and 6 Aug" */
export function list(words) {
    return words.length < 2 ? words.join('') : words.slice(0, -1).join(', ') + ' and ' + words.at(-1);
}
