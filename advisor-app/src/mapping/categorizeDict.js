import { MERCHANTS_EXPENSE, MERCHANTS_BUSINESS, MERCHANTS_BUSINESS_INCOME, MERCHANTS_INCOME, merchantDict, merchantMatch, merchantBusiness, merchantPersonal, merchantKey, merchantVotable, recurringCharges } from './merchants.js';

export { recurringCharges };

const DICTS = {
  expense: merchantDict(MERCHANTS_EXPENSE),
  income: merchantDict(MERCHANTS_INCOME),
  businessExpense: merchantDict(MERCHANTS_BUSINESS),
  businessIncome: merchantDict(MERCHANTS_BUSINESS_INCOME)
};

let crowd = {};

export function setCrowd(rows) {
  crowd = {};
  for (const r of rows || []) crowd[(r.business ? 'b:' : 'p:') + r.merchant] = r.category;
}

export async function loadCrowd(client) {
  const { data, error } = await client.rpc('merchant_crowd');
  if (!error && Array.isArray(data)) setCrowd(data);
}

export function categorizeByDictionary(desc, type, business) {
  const income = type === 'income';
  if (!income) {
    const voted = crowd[(business ? 'b:' : 'p:') + merchantKey(desc)];
    if (voted) return voted;
  }
  if (business && !income) return merchantBusiness(DICTS.businessExpense, desc);
  if (!income) return merchantPersonal(DICTS.expense, desc);
  return merchantMatch(business ? DICTS.businessIncome : DICTS.income, desc, true);
}

export function merchantVoteRows(transactions, business, category) {
  const seen = new Set();
  const rows = [];
  for (const t of transactions) {
    const merchant = merchantVotable(t.desc);
    if (!merchant || seen.has(merchant)) continue;
    seen.add(merchant);
    rows.push({ merchant, business: !!business, category: category && category !== 'שונות' ? category : null, source: 'statement', updated_at: new Date().toISOString() });
  }
  return rows;
}
