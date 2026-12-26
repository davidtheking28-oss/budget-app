import { isLoanEnded, loansNow } from './monthUtils.js';

export function netWorthFigures(data) {
  const mortgage = data.mortgage_scenario;
  const mortgageBalance = !mortgage?.hidden ? Math.max(0, parseFloat(mortgage?.principal) || 0) : 0;
  const loans = [...loansNow((data.loans || []).filter(l => !l.closed && !isLoanEnded(l))), ...(mortgageBalance > 0 ? [{ id: 'mortgage-scenario', fromMortgage: true, name: 'משכנתא', remaining: mortgageBalance, monthly: parseFloat(mortgage.monthly) || 0 }] : [])];
  const totalAssets = (data.assets || []).reduce((s, a) => s + (parseFloat(a.amount) || 0), 0);
  const totalLiabilities = loans.reduce((s, l) => s + (parseFloat(l.remaining) || 0), 0);
  return { loans, totalAssets, totalLiabilities, netWorth: totalAssets - totalLiabilities };
}
