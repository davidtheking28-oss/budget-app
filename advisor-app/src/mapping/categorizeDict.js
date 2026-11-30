import { MERCHANTS_EXPENSE, MERCHANTS_BUSINESS, MERCHANTS_BUSINESS_INCOME, MERCHANTS_INCOME, merchantDict, merchantMatch } from './merchants.js';

const DICTS = {
  expense: merchantDict(MERCHANTS_EXPENSE),
  income: merchantDict(MERCHANTS_INCOME),
  businessExpense: merchantDict(MERCHANTS_BUSINESS),
  businessIncome: merchantDict(MERCHANTS_BUSINESS_INCOME)
};

export function categorizeByDictionary(desc, type, business) {
  const income = type === 'income';
  const key = business ? (income ? 'businessIncome' : 'businessExpense') : (income ? 'income' : 'expense');
  return merchantMatch(DICTS[key], desc);
}
