/**
 * 稅務相關的年度設定。數字會隨年度變動，**需以 ATO 公告確認**。
 * startYear 為所得年度的起始年（例如 2026 代表 2026-07-01 至 2027-06-30）。
 * 未列出的年度沿用最接近的較早年度設定。
 */
export const WHM_FIRST_BRACKET_LIMITS = [
  { startYear: 2025, cents: 4_500_000 },
  { startYear: 2026, cents: 4_500_000 },
]

/** @param {number} startYear */
export function getFirstBracketLimitCents(startYear) {
  const sorted = [...WHM_FIRST_BRACKET_LIMITS].sort((a, b) => a.startYear - b.startYear)
  const earlier = sorted.filter((entry) => entry.startYear <= startYear)
  return (earlier.at(-1) ?? sorted[0]).cents
}

/**
 * 打工度假（WHM）所得稅級距，用於訪客試算的「稅後示意」。**需以 ATO 公告確認**。
 * 每個級距：upToCents＝該級距上限（年所得，含），null 代表以上全部；rate＝邊際稅率（basis points，1500＝15%）。
 * 2024-25 起：0–45,000 15%、45,001–135,000 30%、135,001–190,000 37%、190,001 以上 45%。
 */
export const WHM_TAX_BRACKETS = [
  {
    startYear: 2024,
    brackets: [
      { upToCents: 4_500_000, rateBp: 1500 },
      { upToCents: 13_500_000, rateBp: 3000 },
      { upToCents: 19_000_000, rateBp: 3700 },
      { upToCents: null, rateBp: 4500 },
    ],
  },
]

/** @param {number} startYear */
export function getWhmTaxBrackets(startYear) {
  const sorted = [...WHM_TAX_BRACKETS].sort((a, b) => a.startYear - b.startYear)
  const earlier = sorted.filter((entry) => entry.startYear <= startYear)
  return (earlier.at(-1) ?? sorted[0]).brackets
}

/**
 * Superannuation Guarantee（雇主另付的退休金提撥率），只用於訪客試算的「雇主另付 Super（示意）」。
 * **需以 ATO 公告確認**。rateBp：basis points（1200＝12%）。Super 由雇主另外存入，不從週薪扣除。
 * 2024-25：11.5%；2025-26 起：12%。
 */
export const SUPER_GUARANTEE_RATES = [
  { startYear: 2024, rateBp: 1150 },
  { startYear: 2025, rateBp: 1200 },
]

/** @param {number} startYear */
export function getSuperGuaranteeBp(startYear) {
  const sorted = [...SUPER_GUARANTEE_RATES].sort((a, b) => a.startYear - b.startYear)
  const earlier = sorted.filter((entry) => entry.startYear <= startYear)
  return (earlier.at(-1) ?? sorted[0]).rateBp
}
