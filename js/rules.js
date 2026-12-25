// Decides which category a payment belongs to, by the words in its description.

export const UNSORTED = 'Uncategorised';
/** Money you move to or from your savings, see savings.js. It is not spending. */
export const SAVINGS = 'Savings';

const SHORT_KEYWORD = 4;

/**
 * Well-known South African chains, used when none of your own rules fit. Banks cut long
 * names short, which is why it says PARKIN and not PARKING.
 */
export const KNOWN_SHOPS = {
    'Groceries': ['SPAR', 'SUPERSPAR', 'KWIKSPAR', 'PNP', 'PICK N PAY', 'CHECKERS', 'SHOPRITE', 'USAVE', 'WOOLWORTHS', 'BOXER', 'FOOD LOVER'],
    'Food': ['COFFEE', 'STARBUCKS', 'OCEAN BASKET', 'MCDONALD', 'STEERS', 'NANDO', 'WIMPY', 'SPUR', 'KFC', 'DEBONAIRS', 'UBER EATS', 'MR D FOOD',
        'PIZZA', 'BURGER', 'SUSHI', 'TAKEAWAY', 'TAKE AWAY', 'RESTAURANT', 'CAFE', 'BREAKFAST', 'LUNCH', 'DINNER'],
    'Fuel': ['SASOL', 'ENGEN', 'SHELL', 'BP', 'CALTEX', 'ASTRON', 'TOTALENERGIES'],
    'Transport': ['UBER', 'BOLT', 'GAUTRAIN', 'PARKIN', 'TOLLGATE', 'TOLL PLAZA'],
    'Car': ['TIGER WHEEL', 'SUPA QUICK'],
    'Subscriptions': ['NETFLIX', 'SPOTIFY', 'YOUTUBE', 'GOOGLE ONE', 'SHOWMAX', 'DSTV', 'APPLE.COM/BILL'],
    'Entertainment': ['STER KINEKOR', 'STERKINEKOR', 'NU METRO', 'PLAYSTATION', 'COMPUTICKET'],
    'Wifi': ['MWEB', 'AFRIHOST', 'VUMATEL'],
    'Utilities': ['ELECTRICITY'],
    'Game Pass': ['XBOX', 'GAME PASS', 'GAMEPASS'],
    'Airtime': ['AIRTIME', 'VODACOM', 'MTN', 'TELKOM', 'CELL C'],
    'Health': ['CLICKS', 'DIS-CHEM', 'DISCHEM', 'PHARMACY'],
    'Medical aid': ['DISCOVERY HEALTH', 'DISCOVERY MEDICAL', 'BONITAS', 'MOMENTUM HEALTH'],
    'Shopping': ['TAKEALOT', 'MR PRICE', 'ACKERMANS', 'PEP', 'EDGARS'],
    'Home': ['BUILDERS WAREHOUSE', 'CASHBUILD', 'LEROY MERLIN'],
    'Bank fees': ['#INT PYMT FEE', '#MONTHLY ACCOUNT FEE', 'BANK CHARGES', 'SERVICE FEE'],
    'Income': ['SALARY'],
    [SAVINGS]: ['SAVINGS', 'SAVING'],
};

/** To choose from as long as you have few categories of your own. */
export const STARTERS = ['Groceries', 'Fuel', 'Food', 'Airtime', 'Entertainment', 'Shopping', 'Transport', 'Health', 'Home'];
export const STARTER_BILLS = ['Rent', 'Medical aid', 'Car', 'Insurance', 'Wifi', 'Phone', 'Subscriptions'];

const KNOWN_RULES = Object.entries(KNOWN_SHOPS)
    .flatMap(([category, keywords]) => keywords.map(keyword => ({keyword, category, amount: null, margin: null})));

const isLetterOrDigit = character => /[\p{L}\p{N}]/u.test(character);

/** Capitals with single spaces, so "Uber   Eats" and "UBER EATS" look the same. */
export const normalise = text => (text ?? '').trim().replace(/\s+/g, ' ').toUpperCase();

/** Upper or lower case makes no difference for categories. */
export const same = (a, b) => (a ?? '').toLowerCase() === (b ?? '').toLowerCase();

// Money coming back from savings. This one competes with your own rules, so that a general
// one such as TRANSFER FROM does not turn your savings into income.
const FROM_SAVINGS = {keyword: 'TRANSFER FROM SAVING', category: SAVINGS, amount: null, margin: null};

/** Your own rules first. Only if none of them fit does the list above get a say. Null if nothing fits. */
export const ruleFor = (description, amount, rules) => findRule(description, amount, [...rules, FROM_SAVINGS]) ?? findRule(description, amount, KNOWN_RULES);
export const categorise = (description, amount, rules) => ruleFor(description, amount, rules)?.category ?? UNSORTED;

/**
 * The rule that wins for this payment, or null. If several fit, the longest keyword wins
 * ("UBER EATS" beats "UBER"), then a rule with an amount, then the closest amount, and then
 * the first in the list.
 */
export function findRule(description, amount, rules) {
    const text = normalise(description);
    let best = null;
    for (const rule of rules) {
        if (containsKeyword(text, rule.keyword) && fitsAmount(rule, amount)
                && (best === null || isMoreSpecific(rule, best, amount))) {
            best = rule;
        }
    }
    return best;
}

/** A rule can ask for "about R500". Money in never matches money out. */
function fitsAmount(rule, amount) {
    return rule.amount === null || Math.abs(amount - rule.amount) * 100 <= Math.abs(rule.amount) * rule.margin;
}

function isMoreSpecific(rule, other, amount) {
    if (rule.keyword.length !== other.keyword.length) return rule.keyword.length > other.keyword.length;
    if (rule.amount === null) return false;
    if (other.amount === null) return true;
    return Math.abs(rule.amount - amount) < Math.abs(other.amount - amount);
}

/**
 * True if the keyword is in the text at the start of a word: RENT is in "FLAT RENT" but not
 * in "CURRENT". A short keyword must end the word too, so RENT does not match RENTAL. A long
 * one need not, because banks glue things on: SPOTIFY has to match SPOTIFYZA.
 */
export function containsKeyword(text, keyword) {
    if (!keyword) return false;
    for (let start = text.indexOf(keyword); start >= 0; start = text.indexOf(keyword, start + 1)) {
        const end = start + keyword.length;
        const startsCleanly = start === 0 || !isLetterOrDigit(text[start - 1]) || !isLetterOrDigit(keyword[0]);
        const endsCleanly = keyword.length > SHORT_KEYWORD || end === text.length || !isLetterOrDigit(text[end]);
        if (startsCleanly && endsCleanly) return true;
    }
    return false;
}

// A masked card number (**), anything with two digits in a row, or no letters at all.
const isNumberOrCode = word => word.includes('**') || /\d\d/.test(word) || !/\p{L}/u.test(word);

function startsWith(words, ...start) {
    return words.length > start.length && start.every((word, i) => words[i].toUpperCase() === word);
}

/**
 * The words that payments like this one have in common: without PURCH at the front, and
 * without the card and reference numbers at the end, which are different every time.
 */
export function suggestKeyword(description) {
    const words = normalise(description).split(' ');
    if (startsWith(words, 'PURCH')) words.shift();
    else if (startsWith(words, 'POS', 'PURCHASE')) words.splice(0, 2);
    while (words.length && isNumberOrCode(words.at(-1))) words.pop();
    return words.join(' ') || normalise(description);
}

/** Turns "PURCH CORNER CAFE 12 400000******0000" into "Corner Cafe". Only for showing. */
export function shortName(description) {
    const words = (description ?? '').trim().split(/\s+/);
    if (!words[0]) return 'No description';
    if (startsWith(words, 'PURCH')) words.shift();
    else if (startsWith(words, 'POS', 'PURCHASE') || startsWith(words, 'FNB', 'APP')) words.splice(0, 2);
    while (words.length > 1 && isNumberOrCode(words.at(-1))) words.pop();

    let name = words.join(' ');
    // Card machines put their own name first: "Yoco *Corner Cafe".
    const afterStar = name.slice(name.indexOf('*') + 1).trim();
    if (name.includes('*') && afterStar.length > 3) name = afterStar;
    name = name.replace(/^#INT PYMT FEE-/i, 'Fee: ').replace(/^#/, '');

    // Short capitals are often initials (KFC), so those stay. In a name that is all capitals
    // you can't tell, so there only the first word gets the benefit of the doubt.
    const allCapitals = name === name.toUpperCase();
    return name.split(' ').map((word, i) => {
        const maybeInitials = word.length <= 3 && (!allCapitals || i === 0);
        return maybeInitials || word !== word.toUpperCase() ? word : word[0] + word.slice(1).toLowerCase();
    }).join(' ');
}
