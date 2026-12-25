// Reads the file from FNB (a CSV, or a zip with a CSV in it), and works out what is new.

import {addDays, daysBetween, isRealDate} from './dates.js';
import {sum} from './money.js';
import {containsKeyword, normalise, ruleFor, same, SAVINGS, UNSORTED} from './rules.js';
import {DAYS_FOR_THE_BANK} from './engine.js';
import {nextOrder} from './book.js';
import {CARD} from './card.js';
import {openPots} from './savings.js';

/** A problem with the file that we can explain. Nothing is imported when this happens. */
export class FileProblem extends Error {}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const BIGGEST_FILE = 20 * 1024 * 1024;

// ---------- Opening the file ----------

/** @param bytes the file as an ArrayBuffer */
export async function openFile(name, bytes) {
    if (bytes.byteLength > BIGGEST_FILE) throw new FileProblem('That file is too big to be a bank statement.');
    return new TextDecoder().decode(name.toLowerCase().endsWith('.zip') ? await unzipCsv(bytes) : bytes);
}

/** A zip ends with a list of what is in it. We look up the first CSV there and unpack it. */
async function unzipCsv(bytes) {
    const view = new DataView(bytes);
    let end = bytes.byteLength - 22;
    while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw new FileProblem('That zip file could not be opened. Unzip it yourself and choose the CSV.');

    let at = view.getUint32(end + 16, true);
    for (let left = view.getUint16(end + 10, true); left > 0; left--) {
        const locked = view.getUint16(at + 8, true) & 1;
        const method = view.getUint16(at + 10, true);
        const size = view.getUint32(at + 20, true);
        const nameLength = view.getUint16(at + 28, true);
        const name = new TextDecoder().decode(new Uint8Array(bytes, at + 46, nameLength));
        const start = view.getUint32(at + 42, true);
        if (name.toLowerCase().endsWith('.csv')) {
            if (locked || (method !== 0 && method !== 8)) {
                throw new FileProblem('That zip needs a password. Unzip it yourself and choose the CSV.');
            }
            const data = start + 30 + view.getUint16(start + 26, true) + view.getUint16(start + 28, true);
            const packed = new Blob([new Uint8Array(bytes, data, size)]);
            if (method === 0) return packed.arrayBuffer();
            return new Response(packed.stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
        }
        at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    }
    throw new FileProblem('There is no CSV file inside that zip.');
}

// ---------- Reading the lines ----------

/**
 * The file starts with a few lines about the account, then a row with the column names, then
 * one line per payment. Columns are found by name, so their order does not matter.
 */
export function readCsv(text) {
    const rows = [];
    let columns = null;
    text.split(/\r\n|\r|\n/).forEach((line, i) => {
        const cells = splitLine(line);
        if (cells.every(cell => cell === '')) return;
        if (columns === null) columns = findColumns(cells);
        else rows.push(toRow(cells, columns, i + 1));
    });
    if (columns === null) {
        throw new FileProblem('This does not look like an FNB history. It needs the columns Date, Amount, Balance and Description.');
    }
    if (!rows.length) throw new FileProblem('There are no payments in that file.');
    return rows;
}

function findColumns(cells) {
    const names = cells.map(cell => cell.toLowerCase());
    const columns = {
        date: names.findLastIndex(name => ['date', 'transaction date', 'effective date'].includes(name)),
        text: names.lastIndexOf('description'),
        amount: names.lastIndexOf('amount'),
        balance: names.lastIndexOf('balance'),
    };
    return Object.values(columns).includes(-1) ? null : {...columns, count: cells.length};
}

/** Splits at the commas, except inside "double quotes". Two quotes in there mean one. */
export function splitLine(line) {
    const cells = [''];
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
        if (line[i] === '"' && quoted && line[i + 1] === '"') {
            cells[cells.length - 1] += '"';
            i++;
        } else if (line[i] === '"') quoted = !quoted;
        else if (line[i] === ',' && !quoted) cells.push('');
        else cells[cells.length - 1] += line[i];
    }
    return cells.map(cell => cell.trim());
}

function toRow(cells, columns, number) {
    // A description with commas and no quotes was cut into pieces. Glue it back together.
    if (columns.text === columns.count - 1 && cells.length > columns.count) {
        cells = [...cells.slice(0, columns.text), cells.slice(columns.text).join(', ')];
    }
    if (cells.length <= Math.max(columns.date, columns.text, columns.amount, columns.balance)) {
        throw new FileProblem(`Line ${number} has too few columns.`);
    }
    return {
        date: readDate(cells[columns.date], number), text: cells[columns.text],
        amount: readMoney(cells[columns.amount], number), balance: readMoney(cells[columns.balance], number),
    };
}

function readDate(text, number) {
    let parts = text.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/) ?? text.match(/^(\d{4})(\d\d)(\d\d)$/);
    let [year, month, date] = parts ? parts.slice(1) : [];
    if (!parts && (parts = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/))) [date, month, year] = parts.slice(1);
    if (!parts && (parts = text.match(/^(\d{1,2}) ([a-z]{3}) (\d{4})$/i))) {
        [date, month, year] = [parts[1], MONTHS.indexOf(parts[2].toLowerCase()) + 1, parts[3]];
    }
    const result = [year, String(month).padStart(2, '0'), String(date).padStart(2, '0')].join('-');
    if (!parts || !isRealDate(result)) throw new FileProblem(`Line ${number}: '${text}' is not a date I understand.`);
    return result;
}

export function readMoney(text, number) {
    // Some statements write 100.00Dr for money out and 100.00Cr for money in.
    const [, digits, side] = text.replace(/ /g, '').toUpperCase().match(/^(.*?)(DR|CR)?$/);
    // Stop on anything unexpected. Guessing could turn 100,50 into 10050.
    if (!/^[+-]?((\d{1,3}(,\d{3})+|\d+)(\.\d*)?|\.\d+)$/.test(digits)) {
        throw new FileProblem(`Line ${number}: '${text}' is not an amount I understand.`);
    }
    const cents = Math.round(Math.abs(Number(digits.replace(/,/g, ''))) * 100);
    return side === 'DR' || (side === undefined && digits.startsWith('-')) || (side === 'CR' && digits.startsWith('-')) ? -cents : cents;
}

// ---------- What is new ----------

// Capitals, extra spaces, "PURCH" and card numbers do not make a different payment.
function looseKey(row) {
    const text = row.text.toUpperCase().replace(/\d{6}\*+\d{4}/g, '').replace(/^PURCH /, '').replace(/\s+/g, ' ').trim();
    return row.date + '|' + row.amount + '|' + text;
}
const exactKey = row => looseKey(row) + '|' + row.balance;

/**
 * An id that is the same on every device for the same payment. So if your phone and your
 * computer both import a file, you still get every payment once.
 */
export function bankId(row) {
    let a = 0xdeadbeef;
    let b = 0x41c6ce57;
    for (const character of exactKey(row)) {
        a = Math.imul(a ^ character.codePointAt(0), 2654435761);
        b = Math.imul(b ^ character.codePointAt(0), 1597334677);
    }
    return 'b' + (a >>> 0).toString(36) + (b >>> 0).toString(36);
}

/**
 * The rows that are not saved yet. Each saved payment accounts for one row only, so buying
 * the same thing twice on one day still gives two payments.
 */
export function onlyNew(fromFile, saved) {
    const exact = new Map();
    const alike = new Map();
    const count = (map, key) => map.set(key, (map.get(key) ?? 0) + 1);
    const take = (map, key) => map.get(key) > 0 && Boolean(map.set(key, map.get(key) - 1));
    for (const row of saved) {
        count(exact, exactKey(row));
        count(alike, looseKey(row));
    }
    const seen = new Set();
    const unmatched = fromFile.filter(row => {
        const key = exactKey(row);
        if (seen.has(key)) return false; // the same line twice: two real payments leave different balances
        seen.add(key);
        if (!take(exact, key)) return true;
        take(alike, looseKey(row));
        return false;
    });
    // A statement works out balances in a different order than an export does, so what is
    // left is matched without the balance.
    return unmatched.filter(row => !take(alike, looseKey(row)));
}

/**
 * Which payments you typed in make way for the bank's. The bank is always right, so nothing
 * may be counted twice. But a payment can take a few days to reach the statement, and until
 * then yours is the only record of it.
 *
 * A bank row that replaces yours exactly also takes over the category you chose.
 *
 * The file is about your current account. What you bought with your card is never in it, so that
 * stays. What you paid from your savings can be in it twice: the bank first moves the money to your
 * current account, and then it goes off. When we find that move, yours becomes a payment of your
 * current account with money from those savings (outOf), and the payment itself is looked up too.
 *
 * @return {replaced, changed, waiting}
 */
export function handOver(typed, fresh, first, last) {
    const inRange = typed.filter(mine => mine.date <= last && mine.date >= addDays(first, -DAYS_FOR_THE_BANK));
    let open = inRange.filter(mine => !mine.account);
    const unused = [...fresh];
    const replaced = [], changed = [];
    const apart = (mine, bank) => Math.abs(daysBetween(mine.date, bank.date)), isNear = (mine, bank) => apart(mine, bank) <= DAYS_FOR_THE_BANK;
    const closest = (mine, fits) => unused.filter(bank => isNear(mine, bank) && fits(bank)).sort((a, b) => apart(mine, a) - apart(mine, b))[0];
    const replace = (mine, banks) => {
        open = open.filter(other => other !== mine);
        banks.forEach(bank => {
            unused.splice(unused.indexOf(bank), 1);
            for (const name of ['due', 'plan', 'outOf']) if (mine[name]) bank[name] = mine[name]; // which bill this was, and so on
        });
        replaced.push(mine);
    };
    const takeOver = (mine, bank) => {
        const isSplit = mine.parts && -bank.amount > sum(mine.split, part => part.amount); // that was some work, so keep it as long as it fits
        if ((mine.amount === bank.amount || isSplit) && mine.category !== UNSORTED) Object.assign(bank, {chosen: mine.category, pot: mine.pot, ...(isSplit && {split: mine.split})});
        replace(mine, [bank]);
    };

    for (const mine of inRange.filter(mine => mine.account && mine.account !== CARD && mine.amount < 0)) {
        const {account, ...rest} = mine, overBank = {...rest, outOf: account};
        const move = closest(mine, bank => bank.amount === -mine.amount && [SAVINGS, UNSORTED].some(name => same(name, bank.category)));
        if (move) {
            Object.assign(move, {chosen: SAVINGS, pot: account});
            unused.splice(unused.indexOf(move), 1);
            changed.push(overBank);
            open.push(overBank);
            continue;
        }
        // Without that move, only the payment itself can tell that it went over your current account.
        const bank = closest(mine, bank => bank.amount === mine.amount && [mine.category, UNSORTED].some(name => same(name, bank.category)));
        if (bank) takeOver(overBank, bank);
    }
    // Exact amounts first, so that a rounded one can't take the place of a perfect match.
    for (const fits of [(a, b) => a === b, isAbout]) {
        for (const mine of [...open]) {
            const bank = closest(mine, row => fits(mine.amount, row.amount));
            if (bank) takeOver(mine, bank);
        }
    }
    // One bill that the bank shows in parts, such as a car paid in two transfers.
    for (const mine of [...open]) {
        const parts = unused.filter(row => isNear(mine, row) && same(row.category, mine.category)
            && Math.sign(row.amount) === Math.sign(mine.amount));
        if (parts.length > 1 && isAbout(mine.amount, sum(parts, row => row.amount))) replace(mine, parts);
    }
    // No match. If the bank has had time to process it, the statement is complete for that
    // day and yours goes anyway: perhaps you paid cash, or typed the amount wrong.
    for (const mine of [...open]) {
        if (mine.date < addDays(last, -DAYS_FOR_THE_BANK)) replace(mine, []);
    }
    return {replaced, changed: changed.filter(mine => !replaced.includes(mine)), waiting: open.length};
}

/** People round: R25 for R24.99, R150 for R152.40. So this allows 5%, or R1. */
function isAbout(mine, bank) {
    return Math.sign(mine) === Math.sign(bank) && Math.abs(mine - bank) <= Math.max(Math.abs(mine) * 0.05, 100);
}

/**
 * Whether this file is about another account than the one you have in here, such as your savings.
 * Then it has none of the payments your bank showed for the same days. Two could be a coincidence.
 */
export function isOtherAccount(book, fromFile) {
    const key = ({date, amount}) => date + ' ' + amount, inFile = new Set(fromFile.map(key)), dates = fromFile.map(row => row.date).sort();
    const here = book.rows.filter(row => !row.typed && row.date >= dates[0] && row.date <= dates.at(-1));
    return here.length > 2 && !here.some(row => inFile.has(key(row)));
}

/** What importing this file does: {fresh, known, replaced, changed, waiting}. It changes nothing yet. */
export function planImport(book, fromFile) {
    const bank = book.rows.filter(row => !row.typed);
    let order = nextOrder(book.rows);
    const fresh = onlyNew(fromFile, bank).map(row => {
        const rule = ruleFor(row.text, row.amount, book.rules), category = rule?.category ?? UNSORTED;
        return {...row, id: bankId(row), order: order++, chosen: null, due: null, category, ...(same(category, SAVINGS) && !rule.pot && savingsInText(book, row.text))};
    });
    const dates = fromFile.map(row => row.date).sort();
    const {replaced, changed, waiting} = handOver(book.rows.filter(row => row.typed), fresh, dates[0], dates.at(-1));
    return {fresh, known: fromFile.length - fresh.length, replaced, changed, waiting};
}

/** "TRANSFER TO SAVINGS BICYCLE": if the bank names one of your savings, it is about that one. */
function savingsInText(book, text) {
    const named = openPots(book).filter(pot => containsKeyword(normalise(text), normalise(pot.name)));
    return named.length === 1 ? {chosen: SAVINGS, pot: named[0].id} : {};
}
