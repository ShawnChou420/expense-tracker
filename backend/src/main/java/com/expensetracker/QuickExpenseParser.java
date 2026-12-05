package com.expensetracker;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Apple Pay 自動記帳：解析捷徑送來的交易文字（rawText）。純函式、不碰資料庫，方便測試。
 *
 * <p>只支援已確認的固定格式，看不懂就回 empty，絕不從文字裡「猜」一個金額：
 * <ol>
 *   <li>CommBank 通知：「$43.54 spent at Coles (Griffith Plaza). So far this month you've spent $47.74 on Groceries.」
 *       第一個金額是本次消費，後面的本月累計不採用。</li>
 *   <li>Wallet 三行顯示：「銀行名稱 / 商家, 地點 / $43.54」。</li>
 * </ol>
 * 只接受 $、A$、AU$ 開頭的澳幣金額；US$、€ 等外幣格式一律不符合。
 */
final class QuickExpenseParser {
    private QuickExpenseParser() {}

    record Parsed(long amountCents, String merchant, String merchantLocation, String categoryHint) {}

    private static final String AUD_AMOUNT = "(?:AU?)?\\$\\s?(\\d{1,3}(?:,\\d{3})+|\\d{1,6})(\\.\\d{1,2})?";

    private static final Pattern COMMBANK = Pattern.compile(
        "^\\s*" + AUD_AMOUNT + "\\s+spent\\s+at\\s+(.+?)(?:\\s*\\(([^()]*)\\))?\\s*\\."
            + "(?:\\s+So\\s+far\\s+this\\s+month\\s+you['’]ve\\s+spent\\s+" + "(?:AU?)?\\$\\s?[\\d,]+(?:\\.\\d{1,2})?"
            + "\\s+on\\s+([^.]+?)\\s*\\.)?\\s*$",
        Pattern.CASE_INSENSITIVE | Pattern.DOTALL);

    private static final Pattern AMOUNT_LINE = Pattern.compile("^" + AUD_AMOUNT + "$", Pattern.CASE_INSENSITIVE);

    static Optional<Parsed> parse(String rawText) {
        if (rawText == null || rawText.isBlank()) return Optional.empty();
        String text = rawText.replace(' ', ' ').trim();

        Matcher commbank = COMMBANK.matcher(text);
        if (commbank.matches()) {
            String merchant = commbank.group(3).trim();
            if (merchant.isEmpty()) return Optional.empty();
            return cents(commbank.group(1), commbank.group(2)).map(amount -> new Parsed(amount, merchant,
                blankToEmpty(commbank.group(4)), blankToEmpty(commbank.group(5))));
        }

        List<String> lines = Arrays.stream(text.split("\\R")).map(String::trim).filter(line -> !line.isEmpty()).toList();
        if (lines.size() == 3) {
            Matcher amount = AMOUNT_LINE.matcher(lines.get(2));
            String place = lines.get(1);
            if (amount.matches() && !AMOUNT_LINE.matcher(place).matches()) {
                int comma = place.indexOf(',');
                String merchant = (comma < 0 ? place : place.substring(0, comma)).trim();
                String location = comma < 0 ? "" : place.substring(comma + 1).trim();
                if (merchant.isEmpty()) return Optional.empty();
                return cents(amount.group(1), amount.group(2)).map(value -> new Parsed(value, merchant, location, ""));
            }
        }
        return Optional.empty();
    }

    private static Optional<Long> cents(String whole, String fraction) {
        BigDecimal value = new BigDecimal(whole.replace(",", "") + (fraction == null ? "" : fraction));
        long cents = value.multiply(BigDecimal.valueOf(100)).setScale(0, RoundingMode.UNNECESSARY).longValueExact();
        return cents > 0 && cents <= 9_999_999 ? Optional.of(cents) : Optional.empty();
    }

    private static String blankToEmpty(String value) {
        return value == null ? "" : value.trim();
    }

    // ---- 分類提示 ----

    /** 支出小類 → 大類；與前端 domain/expenses.js 的 EXPENSE_GROUPS 一致 */
    static final Map<String, String> CATEGORY_GROUPS = Map.ofEntries(
        Map.entry("RENT", "HOUSING"), Map.entry("UTILITIES", "HOUSING"),
        Map.entry("GROCERIES", "FOOD"), Map.entry("DINING", "FOOD"), Map.entry("COFFEE", "FOOD"),
        Map.entry("FUEL", "TRANSPORT"), Map.entry("CAR", "TRANSPORT"), Map.entry("TRANSIT", "TRANSPORT"),
        Map.entry("FITNESS", "LIFE"), Map.entry("PHONE", "LIFE"), Map.entry("SHOPPING", "LIFE"),
        Map.entry("TRAVEL", "LIFE"), Map.entry("FUN", "LIFE"),
        Map.entry("HEALTH_INSURANCE", "INSURANCE"), Map.entry("CAR_INSURANCE", "INSURANCE"),
        Map.entry("OTHER_INSURANCE", "INSURANCE"),
        Map.entry("LOAN", "FINANCE"),
        Map.entry("OTHER", "OTHER"));

    /** 銀行或捷徑常見的分類名稱（小寫）→ 小類 */
    private static final Map<String, String> HINT_NAMES = Map.ofEntries(
        Map.entry("groceries", "GROCERIES"), Map.entry("grocery", "GROCERIES"), Map.entry("supermarkets", "GROCERIES"),
        Map.entry("dining", "DINING"), Map.entry("restaurants", "DINING"), Map.entry("eating out", "DINING"),
        Map.entry("food & drink", "DINING"), Map.entry("takeaway", "DINING"),
        Map.entry("coffee", "COFFEE"), Map.entry("cafes", "COFFEE"),
        Map.entry("fuel", "FUEL"), Map.entry("petrol", "FUEL"),
        Map.entry("transport", "TRANSIT"), Map.entry("public transport", "TRANSIT"),
        Map.entry("shopping", "SHOPPING"), Map.entry("entertainment", "FUN"), Map.entry("travel", "TRAVEL"),
        Map.entry("utilities", "UTILITIES"), Map.entry("phone & internet", "PHONE"));

    /**
     * 來源提供的分類提示 → {group, category}；對應不到合法分類就回 empty（交給商家關鍵字判斷）。
     * 已實現投資虧損等特殊類別不接受由外部指定。
     */
    static Optional<String[]> mapCategoryHint(String hint) {
        if (hint == null || hint.isBlank()) return Optional.empty();
        String trimmed = hint.trim();
        String code = trimmed.toUpperCase(Locale.ROOT);
        if (!CATEGORY_GROUPS.containsKey(code)) code = HINT_NAMES.get(trimmed.toLowerCase(Locale.ROOT));
        if (code == null) return Optional.empty();
        return Optional.of(new String[] { CATEGORY_GROUPS.get(code), code });
    }
}
