import { formatCentsIn } from '../domain/displayCurrency.js'
import { amountsHidden } from '../services/amountPrivacy.js'
import { useCurrency } from './ledger'
import { useShared } from './shared'

/** 顯示金額一律走這裡：隱藏金額時不會把原值放進畫面。 */
export function useMoney() {
  const hidden = useShared(amountsHidden) as boolean
  const currency = useCurrency()
  return {
    hidden,
    code: currency.code,
    money: (cents: number | null) =>
      hidden ? '••••' : cents == null ? '—' : formatCentsIn(cents, currency),
  }
}
