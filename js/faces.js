// Every category has a face: a small picture on a colour. You find Groceries in a list before you
// have read it. The same category has the same face everywhere.
//
// The colour says what kind of thing it is, so that it means something:
//
//   leaf    groceries, and what is good for you        amber   eating out, holidays
//   indigo  getting around                             brown   your home
//   sky     what keeps you connected and covered       plum    fun, clothes, and your credit card
//   slate   the bank, and rows of the app itself       teal    what is yours: income and savings
//
// Red is not in it, because red means too much. style.css has the colours themselves.

import {html, icon} from './html.js';
import {containsKeyword, normalise} from './rules.js';

const DRAWINGS = {
    cart: 'M3.5 4.5h2.3l2.1 10h9.4l2.2-7H6.5M9 17.9a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4zM16.2 17.9a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4z',
    fork: 'M7 3.5v17M4.3 3.5v4.2a2.7 2.7 0 0 0 5.4 0V3.5M17.2 20.5v-17c-2.3 1-3.6 3.7-3.6 7.2v2.2h3.6',
    glass: 'M6 4.5h12l-1.1 6.8a5 5 0 0 1-9.8 0zM12 15.5v4.7M8.3 20.2h7.4',
    pump: 'M5 20.5V5.6a2.1 2.1 0 0 1 2.1-2.1h5a2.1 2.1 0 0 1 2.1 2.1v14.9M3.5 20.5h12.2M7.8 7h3.7v3.5H7.8zM14.2 12.3h1.3a1.6 1.6 0 0 1 1.6 1.6v2.8a1.6 1.6 0 0 0 3.2 0V9.5l-3-3',
    car: 'M4.2 17v-4.6l2-4.9A2 2 0 0 1 8 6.2h8a2 2 0 0 1 1.8 1.3l2 4.9V17zM4.6 12h14.8M7.6 14.5h.4M16 14.5h.4M6.2 17.2v1.9M17.8 17.2v1.9',
    bus: 'M5.3 17V6a2.2 2.2 0 0 1 2.2-2.2h9A2.2 2.2 0 0 1 18.7 6v11zM5.3 11.6h13.4M8.4 14.4h.3M15.3 14.4h.3M7.8 17.2v2.5M16.2 17.2v2.5',
    house: 'M3.8 11.3 12 4.4l8.2 6.9M6 9.7v9.8h12V9.7M10 19.5v-5.3h4v5.3',
    sofa: 'M5.5 10.8V8.2A2.2 2.2 0 0 1 7.7 6h8.6a2.2 2.2 0 0 1 2.2 2.2v2.6M3.5 12.6a1.7 1.7 0 0 1 3.4 0v2h10.2v-2a1.7 1.7 0 0 1 3.4 0v5.1h-17zM5.5 17.9v1.7M18.5 17.9v1.7',
    bolt: 'M13 3.5 5.5 13.5h5.5l-1 7 8.5-10.5h-5.9z',
    wifi: 'M3.3 9.6a12.5 12.5 0 0 1 17.4 0M6.3 13a8.2 8.2 0 0 1 11.4 0M9.3 16.3a3.9 3.9 0 0 1 5.4 0M12 19.5h.01',
    phone: 'M8.2 3.5h7.6a1.7 1.7 0 0 1 1.7 1.7v13.6a1.7 1.7 0 0 1-1.7 1.7H8.2a1.7 1.7 0 0 1-1.7-1.7V5.2a1.7 1.7 0 0 1 1.7-1.7zM10.7 17.5h2.6',
    heart: 'M12 19.8S3.8 15.1 3.8 9.3A4.4 4.4 0 0 1 12 7.2a4.4 4.4 0 0 1 8.2 2.1c0 5.8-8.2 10.5-8.2 10.5z',
    cross: 'M9.3 4h5.4v5.3H20v5.4h-5.3V20H9.3v-5.3H4V9.3h5.3z',
    shield: 'M12 3.5l7 2.6v5.3c0 4.3-2.9 7.5-7 9.1-4.1-1.6-7-4.8-7-9.1V6.1z',
    play: 'M5.2 5.3h13.6A1.7 1.7 0 0 1 20.5 7v10a1.7 1.7 0 0 1-1.7 1.7H5.2A1.7 1.7 0 0 1 3.5 17V7a1.7 1.7 0 0 1 1.7-1.7zM10.2 9v6l4.9-3z',
    game: 'M8 7.5h8a4.8 4.8 0 0 1 4.7 5.7l-.6 3a2 2 0 0 1-3.5.9L15 15H9l-1.6 2.1a2 2 0 0 1-3.5-.9l-.6-3A4.8 4.8 0 0 1 8 7.5zM8.6 9.9v2.8M7.2 11.3H10M15.6 11.3h.01',
    ticket: 'M4 6.8h16v3.4a1.8 1.8 0 0 0 0 3.6v3.4H4v-3.4a1.8 1.8 0 0 0 0-3.6zM14 7v1.7M14 11.2v1.6M14 15.3V17',
    bag: 'M5.8 8h12.4l1 12H4.8zM8.7 10.7V7.2a3.3 3.3 0 0 1 6.6 0v3.5',
    shirt: 'M8.5 4 3.4 7l1.9 4.2 2.3-1V20h8.8v-9.8l2.3 1L20.6 7l-5.1-3a3.6 3.6 0 0 1-7 0z',
    gift: 'M4.8 11.5h14.4V20H4.8zM3.5 7.8h17v3.7h-17zM12 7.8V20M12 7.8S11 4 8.6 4a1.9 1.9 0 0 0 0 3.8zM12 7.8S13 4 15.4 4a1.9 1.9 0 0 1 0 3.8z',
    sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 3.2v1.5M12 19.3v1.5M3.2 12h1.5M19.3 12h1.5M5.8 5.8l1.1 1.1M17.1 17.1l1.1 1.1M5.8 18.2l1.1-1.1M17.1 6.9l1.1-1.1',
    cap: 'M12 5 2.8 9.5 12 14l9.2-4.5zM6.5 11.6v4.5c1.6 1.5 3.4 2.2 5.5 2.2s3.9-.7 5.5-2.2v-4.5M21.2 9.5v4.8',
    paw: 'M12 12.2c-2.7 0-5 2.5-5 4.8 0 1.5 1.1 2.3 2.4 2.3 1 0 1.6-.5 2.6-.5s1.6.5 2.6.5c1.3 0 2.4-.8 2.4-2.3 0-2.3-2.3-4.8-5-4.8zM5.2 10.1v.9M9.1 6v1.2M14.9 6v1.2M18.8 10.1v.9',
    scissors: 'M6.5 15a2.4 2.4 0 1 0 0 4.8 2.4 2.4 0 0 0 0-4.8zM17.5 15a2.4 2.4 0 1 0 0 4.8 2.4 2.4 0 0 0 0-4.8zM8 15.5 16.7 4M16 15.5 7.3 4',
    weight: 'M7.3 7v10M4 9.3v5.4M16.7 7v10M20 9.3v5.4M7.3 12h9.4',
    bank: 'M4 9.3 12 4.3l8 5zM6 9.6v7M10 9.6v7M14 9.6v7M18 9.6v7M4 19.7h16M5.2 16.7h13.6',
    percent: 'M6 18 18 6M8 5.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4zM16 13.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4z',
    card: 'M5.2 5.5h13.6a1.7 1.7 0 0 1 1.7 1.7v9.6a1.7 1.7 0 0 1-1.7 1.7H5.2a1.7 1.7 0 0 1-1.7-1.7V7.2a1.7 1.7 0 0 1 1.7-1.7zM3.5 9.9h17M7 14.7h3.3',
    notes: 'M3.5 6.8h17v10.4h-17zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM6.3 10h.01M17.7 14h.01',
    briefcase: 'M5.2 8h13.6a1.7 1.7 0 0 1 1.7 1.7v8a1.7 1.7 0 0 1-1.7 1.7H5.2a1.7 1.7 0 0 1-1.7-1.7v-8A1.7 1.7 0 0 1 5.2 8zM8.9 8V6a1.4 1.4 0 0 1 1.4-1.4h3.4A1.4 1.4 0 0 1 15.1 6v2M3.5 13h17',
    jar: 'M7.8 4h8.4M8.7 4v2.3C6.9 7.1 6 8.5 6 10.3V18a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-7.7c0-1.8-.9-3.2-2.7-4V4M6 12.7h12',
    flag: 'M6 20.5V4h12l-2.8 4 2.8 4H6',
    lines: 'M4.5 7h15M4.5 12h10M4.5 17h6',
    receipt: 'M6 3.5v17l2-1.5 2 1.5 2-1.5 2 1.5 2-1.5 2 1.5v-17zM9 8.3h6M9 12.3h6',
    wallet: 'M18.3 8.7V7.6a1.7 1.7 0 0 0-1.7-1.7H5.6a2.1 2.1 0 0 0 0 4.2h13.2a1.7 1.7 0 0 1 1.7 1.7v5.4a1.7 1.7 0 0 1-1.7 1.7H5.7a2.2 2.2 0 0 1-2.2-2.2V8M16.5 14.5h.01',
    swap: 'M4.5 8.3h14.3M15.3 4.8l3.5 3.5-3.5 3.5M19.5 15.7H5.2M8.7 12.2l-3.5 3.5 3.5 3.5',
    calendar: 'M5.2 5.5h13.6a1.7 1.7 0 0 1 1.7 1.7v11a1.7 1.7 0 0 1-1.7 1.7H5.2a1.7 1.7 0 0 1-1.7-1.7v-11a1.7 1.7 0 0 1 1.7-1.7zM3.5 10h17M8 3.5v3.7M16 3.5v3.7',
    layers: 'M12 4 3.5 8.3 12 12.6l8.5-4.3zM3.5 12.3l8.5 4.3 8.5-4.3M3.5 16.2l8.5 4.3 8.5-4.3',
    list: 'M8.5 6.5h11.5M8.5 12h11.5M8.5 17.5h11.5M4.3 6.5h.01M4.3 12h.01M4.3 17.5h.01',
    race: 'M4 18.5c4.5 0 5-9 9-9 3 0 3.5 2.5 7 2.5M4 14.5c5 0 6.5-9 16-9',
    tick: 'M5 12.5 10 17l9-10',
    again: 'M5.2 10.8a7 7 0 0 1 12-3.6l2.3 2.3M19.5 4.9v4.6h-4.6M18.8 13.2a7 7 0 0 1-12 3.6l-2.3-2.3M4.5 19.1v-4.6h4.6',
    question: 'M9 9.2a3 3 0 1 1 4.5 2.6c-1 .6-1.5 1.1-1.5 2.2M12 17.3h.01',
};

/** The drawing, its colour, and the words in the name of a category that ask for it. The longest word wins. */
const FACES = [
    ['cart', 'leaf', ['GROCERIES', 'GROCERY', 'SUPERMARKET', 'HOUSEHOLD']],
    ['fork', 'amber', ['FOOD', 'EATING', 'TAKEAWAY', 'RESTAURANT', 'LUNCH', 'SNACKS', 'COFFEE']],
    ['glass', 'amber', ['DRINKS', 'GOING OUT', 'ALCOHOL', 'PARTY']],
    ['pump', 'indigo', ['FUEL', 'PETROL', 'DIESEL']],
    ['car', 'indigo', ['CAR', 'VEHICLE', 'MOTOR', 'TYRES']],
    ['bus', 'indigo', ['TRANSPORT', 'TAXI', 'UBER', 'BUS', 'TRAIN', 'PARKING', 'TOLL']],
    ['house', 'brown', ['RENT', 'BOND', 'MORTGAGE', 'LEVY', 'LEVIES', 'RATES']],
    ['sofa', 'brown', ['HOME', 'FURNITURE', 'APPLIANCES', 'GARDEN', 'DECOR']],
    ['paw', 'brown', ['PET', 'PETS', 'DOG', 'CAT', 'VET']],
    ['bolt', 'sky', ['UTILITIES', 'ELECTRICITY', 'POWER', 'WATER', 'PREPAID']],
    ['wifi', 'sky', ['WIFI', 'INTERNET', 'FIBRE']],
    ['phone', 'sky', ['AIRTIME', 'PHONE', 'CELLPHONE', 'DATA', 'MOBILE']],
    ['cross', 'sky', ['MEDICAL', 'DOCTOR', 'DENTIST', 'PHARMACY']],
    ['shield', 'sky', ['INSURANCE', 'COVER', 'FUNERAL', 'SECURITY']],
    ['heart', 'leaf', ['HEALTH', 'WELLNESS']],
    ['weight', 'leaf', ['GYM', 'SPORT', 'FITNESS', 'TRAINING']],
    ['cap', 'indigo', ['STUDY', 'STUDIES', 'SCHOOL', 'EDUCATION', 'UNIVERSITY', 'COURSE', 'BOOKS']],
    ['play', 'plum', ['SUBSCRIPTION', 'STREAMING', 'MUSIC', 'SOFTWARE']],
    ['ticket', 'plum', ['ENTERTAINMENT', 'MOVIES', 'EVENTS', 'HOBBY', 'HOBBIES', 'FUN']],
    ['game', 'plum', ['GAME', 'GAMES', 'GAMING', 'PLAYSTATION', 'XBOX']],
    ['bag', 'plum', ['SHOPPING', 'ONLINE']],
    ['shirt', 'plum', ['CLOTHES', 'CLOTHING', 'SHOES']],
    ['gift', 'plum', ['GIFT', 'GIFTS', 'PRESENTS', 'FAMILY', 'CHRISTMAS', 'BIRTHDAY', 'DONATION', 'CHARITY']],
    ['scissors', 'plum', ['CARE', 'HAIR', 'HAIRCUT', 'BEAUTY', 'COSMETICS']],
    ['sun', 'amber', ['HOLIDAY', 'TRAVEL', 'TRIP', 'VACATION', 'FLIGHTS']],
    ['bank', 'slate', ['BANK', 'FEE', 'FEES', 'CHARGES', 'LOAN', 'TAX', 'FINES']],
    ['card', 'plum', ['CARD', 'CREDIT CARD', 'REPAYMENT']],
    ['notes', 'slate', ['CASH', 'WITHDRAWAL']],
    ['swap', 'slate', ['TRANSFER']],
    ['percent', 'teal', ['INTEREST']],
    ['briefcase', 'teal', ['INCOME', 'SALARY', 'WAGES', 'BONUS', 'FREELANCE', 'WORK', 'REFUND']],
    ['flag', 'teal', ['SAVINGS', 'SAVING']],
    ['jar', 'teal', ['TAX-FREE', 'EMERGENCY', 'RAINY DAY', 'INVESTMENT', 'RETIREMENT']],
    ['question', 'slate', ['UNCATEGORISED']],
];
const WORDS = FACES.flatMap(([drawing, colour, words]) => words.map(word => ({drawing, colour, word}))).sort((a, b) => b.word.length - a.word.length);
const FREE = ['leaf', 'amber', 'indigo', 'brown', 'sky', 'plum']; // for a name that we don't know

const tile = (inside, colour) => html`<span class="face ${colour}" aria-hidden="true">${inside}</span>`;

/** The face of a category, or of one of your savings. A name we don't know gets its first letter, and always the same colour. */
export function face(name) {
    const text = normalise(name), known = WORDS.find(({word}) => containsKeyword(text, word));
    if (known) return tile(icon(DRAWINGS[known.drawing]), known.colour);
    return tile([...text][0] ?? '?', FREE[[...text].reduce((total, letter) => total + letter.codePointAt(0), 0) % FREE.length]);
}

/** The rows of the app itself. The first ones are also parts of the bar with your money, and there they have the same colour. */
const PLACES = {
    bills: ['receipt', 'indigo'], budgets: ['lines', 'amber'], card: ['card', 'plum'], savings: ['flag', 'teal'], others: ['swap', 'slate'],
    have: ['wallet', 'slate'], income: ['briefcase', 'slate'], together: ['layers', 'slate'], ahead: ['calendar', 'slate'], flow: ['swap', 'slate'],
    payments: ['list', 'slate'], unplanned: ['question', 'slate'], update: ['bank', 'slate'], counts: ['tick', 'slate'], regular: ['again', 'slate'], compare: ['race', 'slate'],
};

export const place = name => tile(icon(DRAWINGS[PLACES[name][0]]), PLACES[name][1]);

/** Of something in your plan: a budget, a bill, savings or income. */
export const faceOf = (type, {category, name}) => type === 'income' ? place('income') : face(category ?? name);
