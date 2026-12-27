/*
|--------------------------------------------------------------------------
| FINANCE MATH
|--------------------------------------------------------------------------
| EMI and premium estimates. The app mirrors these in utils/financeFormat.js
| so the quote is instant; the server value is the one that is stored.
*/

const round = (value) => Math.round(value * 100) / 100;

/* Reducing-balance EMI: P·r(1+r)^n / ((1+r)^n − 1), r = annual% / 12 / 100 */
export const calcEmi = (principal, annualRatePercent, months) => {
  if (!(principal > 0) || !(months > 0)) return 0;

  const r = annualRatePercent / 12 / 100;

  if (r === 0) return round(principal / months);

  const growth = Math.pow(1 + r, months);

  return round((principal * r * growth) / (growth - 1));
};

export const calcLoanQuote = (principal, annualRatePercent, months, processingFeePercent = 0) => {
  const emi = calcEmi(principal, annualRatePercent, months);
  const totalPayable = round(emi * months);

  return {
    rate: annualRatePercent,
    emi,
    totalPayable,
    totalInterest: round(Math.max(totalPayable - principal, 0)),
    processingFee: round((principal * processingFeePercent) / 100),
  };
};

/* Premium = cover × yearly rate% × term/12, never below the minimum premium */
export const calcPremium = (cover, ratePercent, months, minPremium = 0) => {
  if (!(cover > 0) || !(months > 0)) return 0;

  return round(Math.max((cover * ratePercent * months) / 12 / 100, minPremium));
};
