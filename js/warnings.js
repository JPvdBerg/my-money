// Says when you spend too much for a budget, or too fast to make it to payday.

import {budgetsIn, dailyPlan, forecast, runsOutOn, usualSpending} from './engine.js';
import {about, perDay} from './money.js';
import {day, daysBetween} from './dates.js';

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
        // With a daily budget, going on after that day means spending its money.
        const plans = book.budgets.filter(b => b.perDay && !b.fixed);
        const kept = now.setAside === 0 ? null : plans.length === 1 ? plans[0].category.toLowerCase() : 'daily budget';
        list.unshift({over: false,
            title: `At your usual ${about(usual)} a day, ${kept ? 'you reach your ' + kept + ' money' : 'it runs out'} on ${day(date, book.today)}.`, text: ''});
    }
    return list;
}
