// Amounts are whole cents: R12.50 is 1250. Computers can't store 0.1 exactly, so adding up
// rands goes wrong by a cent sooner or later. Whole numbers never do.
// Negative is money out, positive is money in.
//
// On the screen you mostly see whole rands. Two places must never disagree by a rand, so there
// is one way to round for each kind of amount:
//
//     about     what happened, or will be asked: spent, paid, to pay, came in, over a budget
//     whole     what you still have: left, on hand, saved. Down, so it never promises too much
//     shortBy   what you don't have. Up, for the same reason

/** What goes between thousands. This space never ends a line, so an amount always stays in one piece. */
export const THOUSANDS = {space: '\u00a0', comma: ','};
let between = THOUSANDS.space;
/** Which one you like better is up to you, see Settings. */
export const writeThousands = how => { between = THOUSANDS[how] ?? THOUSANDS.space; };

const sign = cents => cents < 0 ? '-' : '';
const thousands = number => String(number).replace(/\B(?=(\d{3})+$)/g, between);

/** R1 234.50 */
export function rand(cents) {
    return whole(cents) + centsPart(cents);
}

/** R1 234, rounded down. */
export function whole(cents) {
    return sign(cents) + 'R' + thousands(Math.floor(Math.abs(cents) / 100));
}

/** Only the cents, ".50". */
export const centsPart = cents => '.' + String(Math.abs(cents) % 100).padStart(2, '0');

/** How much you are short, rounded up. */
export const shortBy = cents => whole(Math.ceil(Math.abs(cents) / 100) * 100);

/** Rounded to the nearest rand. */
export const about = cents => whole(roundRand(cents));

/** For a payment: money in gets a plus. Money out is written plainly, because most is. */
export const payment = cents => cents > 0 ? '+' + rand(cents) : rand(Math.abs(cents));

/** The nearest whole number. Halves go away from zero, like on paper. */
export const round = number => Math.sign(number) * Math.floor(Math.abs(number) + 0.5);
export const roundRand = cents => round(cents / 100) * 100;
export const floorRand = cents => Math.floor(cents / 100) * 100;

/** Divides an amount over some days, rounded down to whole rands. */
export const perDay = (cents, days) => floorRand(cents / days);

export const sum = (list, amount = item => item) => list.reduce((total, item) => total + amount(item), 0);

/**
 * Reads what you typed: 24.99, 24,99, R24.99, 1 250 and 1,250.00 all work, and 45 + 30 too. Returns
 * cents, or null for anything else.
 */
export function readAmount(text) {
    const typed = String(text ?? '').replace(/[\sR]/gi, '').replace(/([^+])\+$/, '$1'); // you are still typing the next one
    const amounts = typed.split('+').map(readOne);
    return amounts.includes(null) ? null : sum(amounts);
}
function readOne(typed) {
    let clean = typed;
    clean = /^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(clean)
        ? clean.replace(/,/g, '')      // commas between thousands
        : clean.replace(',', '.');     // a comma before the cents
    return /^\d{1,9}(\.\d{1,2})?$/.test(clean) ? Math.round(Number(clean) * 100) : null;
}

/** Whether this is the amount you are looking for. 345 finds R345.28 too, and 345.2 finds nothing else than R345.20. */
export function isAmount(cents, text) {
    const wanted = readAmount(text), size = Math.abs(cents);
    return wanted !== null && (/[.,]\d{1,2}$/.test(text.trim()) ? size === wanted : [Math.floor(size / 100), Math.round(size / 100)].includes(wanted / 100));
}

/** For in a text box: 1250 becomes "12.50", and nothing stays empty. */
export const forInput = cents => cents == null ? '' : cents % 100 ? (cents / 100).toFixed(2) : String(cents / 100);
