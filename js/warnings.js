// Says when you spend too much for a budget, or too fast to make it to payday.

import {budgetsIn, dailyPlan, forecast, runsOutOn, usualSpending} from './engine.js';
import {about, perDay} from './money.js';
import {day, daysBetween} from './dates.js';

/** What the money that is kept aside is for, to use in a sentence. */
export function keptFor({kept}) {
    const names = kept.map(item => item.category.toLowerCase());
    return names.length > 2 ? 'your budgets' : names.join(' and ');
}

/** The worst first. An empty list means nothing is wrong. Each has a title and a text. */
export function warnings(book, now = forecast(book)) {
    const list = [];
    for (const line of budgetsIn(book, book.pay).everyday) {
        const {category, id} = line.budget;
        if (line.over > 0) {
            list.push({category, budget: id, over: true, title: `${category} is over by ${about(line.over)}.`,
                text: `The plan was ${about(line.limit)} until payday.`});
        } else if (line.tooFast) {
            const plan = line.byDay ? dailyPlan(book, line) : null;
            const aDay = plan ? plan.fromHere : perDay(line.left, Math.max(1, daysBetween(book.today, book.pay.end)));
            list.push({category, budget: id, over: false, title: `${category} is going too fast.`,
                text: `${about(aDay)} a day keeps you inside it.`});
        }
    }
    list.sort((a, b) => Number(b.over) - Number(a.over));

    if (now.afterBills < 0) return list; // the front page already says you are short
    if (now.free < 0) {
        return list; // the front page already says that too
    }

    // All of your free money, at the speed you really spend it.
    const usual = usualSpending(book).perDay;
    const date = runsOutOn(book, now, usual);
    if (date) {
        // Going on after that day means spending money you kept for a budget.
        list.unshift({over: false,
            title: `At your usual ${about(usual)} a day, ${now.kept.length ? 'you reach the money for ' + keptFor(now) : 'it runs out'} on ${day(date, book.today)}.`, text: ''});
    }
    return list;
}
