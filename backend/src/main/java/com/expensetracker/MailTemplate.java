package com.expensetracker;

import java.util.Locale;
import org.springframework.web.util.HtmlUtils;

/** Only fixed copy, a validated first-party link or a generated code goes into these messages. */
final class MailTemplate {
    private MailTemplate() {}

    record Message(String subject, String text, String html) {
        @Override public String toString() { return "MailTemplate.Message[redacted]"; }
    }

    record Copy(String verify, String change, String verifyIntro, String changeIntro, String button,
                String lifetime, String ignore, String changed, String changedInfo, String reset,
                String register, String codeInfo, String codeExpiry, String passwordUpdated,
                String passwordInfo, String welcome, String welcomeInfo) {}

    private static final Copy ZH = new Copy(
        "確認你的 Expense Tracker 信箱", "確認你的 Expense Tracker 新信箱",
        "請確認這是你用來登入 Expense Tracker 的信箱。完成後就能使用需要驗證的功能。",
        "你要求更改登入信箱。確認後，這個地址會取代原來的登入信箱。",
        "確認信箱", "連結 30 分鐘內有效，只能使用一次。開啟頁面後，請再按「確認信箱」。",
        "如果不是你本人操作，請忽略這封信，不要轉寄。", "你的 Expense Tracker 登入信箱已變更",
        "此地址已不再用於登入。如果這不是你的操作，請立即聯絡客服，並保護你的信箱。",
        "你的重設密碼驗證碼", "你的註冊驗證碼", "請在 Expense Tracker 輸入以下驗證碼。請勿告知他人。",
        "驗證碼 10 分鐘內有效。", "你的 Expense Tracker 密碼已重設",
        "你已重設密碼，其他登入工作階段已結束。如果這不是你的操作，請立即聯絡客服。",
        "歡迎使用 Expense Tracker", "帳號已建立。現在可以設定時薪、加入班次，記下這週的第一筆支出。");
    private static final Copy EN = new Copy(
        "Confirm your Expense Tracker email", "Confirm your new Expense Tracker email",
        "Confirm the email you use to sign in to Expense Tracker to unlock features that require verification.",
        "You requested a change to your sign-in email. Once confirmed, this address will replace the old one.",
        "Confirm email", "This link works once for 30 minutes. On the page that opens, select “Confirm email”.",
        "If you didn’t request this, ignore the email and don’t forward it.", "Your Expense Tracker email changed",
        "This address is no longer used to sign in. If you didn’t make this change, contact support and secure your inbox immediately.",
        "Your password reset code", "Your registration code", "Enter this code in Expense Tracker. Never share it.",
        "This code expires in 10 minutes.", "Your Expense Tracker password was reset",
        "Your password has been reset and your other sessions have ended. If you didn’t request this, contact support immediately.",
        "Welcome to Expense Tracker", "Your account is ready. Set your hourly rate, add a shift and record your first expense.");
    private static final Copy JA = new Copy(
        "Expense Tracker のメールアドレスを確認", "Expense Tracker の新しいメールアドレスを確認",
        "ログインに使うメールアドレスを確認すると、本人確認が必要な機能が使えるようになります。",
        "ログイン用メールアドレスの変更を受け付けました。確認後はこのアドレスが新しいログイン先になります。",
        "メールアドレスを確認", "リンクは 30 分間、1 回だけ有効です。開いたページで「メールアドレスを確認」を押してください。",
        "心当たりがない場合は、転送せずにこのメールを破棄してください。", "Expense Tracker のログイン用メールアドレスが変更されました",
        "このアドレスではログインできなくなりました。心当たりがない場合は、すぐにサポートに連絡し、メールアカウントを保護してください。",
        "パスワード再設定コード", "登録用確認コード", "以下のコードを Expense Tracker に入力してください。他の人には教えないでください。",
        "有効期限は 10 分です。", "Expense Tracker のパスワードを再設定しました",
        "パスワードを再設定し、他の端末からログアウトしました。心当たりがない場合はすぐにサポートに連絡してください。",
        "Expense Tracker へようこそ", "アカウントを作成しました。時給とシフトを設定し、最初の支出を記録しましょう。");
    private static final Copy KO = new Copy(
        "Expense Tracker 이메일을 인증해 주세요", "Expense Tracker 새 이메일을 인증해 주세요",
        "로그인 이메일을 인증하면 인증이 필요한 기능을 이용할 수 있어요.",
        "로그인 이메일 변경을 요청하셨어요. 인증이 끝나면 이 주소로 로그인하시면 돼요.",
        "이메일 인증", "이 링크는 30분 동안 한 번만 사용할 수 있어요. 열리는 페이지에서 ‘이메일 인증’을 누르세요.",
        "직접 요청하지 않았다면 이 메일을 무시하고 전달하지 마세요.", "Expense Tracker 로그인 이메일이 변경됐어요",
        "더 이상 이 주소로 로그인할 수 없어요. 직접 변경하지 않았다면 즉시 고객 지원팀에 연락하고 이메일 계정을 보호하세요.",
        "비밀번호 재설정 코드", "가입 인증 코드", "Expense Tracker에 아래 코드를 입력하세요. 다른 사람에게 알려주지 마세요.",
        "코드는 10분 동안 유효해요.", "Expense Tracker 비밀번호가 재설정됐어요",
        "비밀번호가 재설정되어 다른 기기에서 로그아웃됐어요. 직접 요청하지 않았다면 즉시 고객 지원팀에 연락하세요.",
        "Expense Tracker에 오신 것을 환영해요", "계정이 생성됐어요. 시급과 근무 일정을 설정하고 첫 지출을 기록해 보세요.");

    static String language(String locale) {
        if (locale == null || locale.isBlank()) return "zh-TW"; // clients before v2.2
        return switch (Locale.forLanguageTag(locale).getLanguage()) {
            case "zh" -> "zh-TW";
            case "ja" -> "ja";
            case "ko" -> "ko";
            default -> "en-AU";
        };
    }

    private static Copy copy(String locale) {
        return switch (language(locale)) {
            case "zh-TW" -> ZH;
            case "ja" -> JA;
            case "ko" -> KO;
            default -> EN;
        };
    }

    static Message link(String locale, boolean change, String url) {
        var t = copy(locale);
        String action = """
            <p style="margin:24px 0">
              <a href="%s" rel="noreferrer" style="display:inline-block;padding:14px 24px;background:#234c43;color:#fff;border-radius:8px;font-weight:700;text-decoration:none">%s</a>
            </p>
            """.formatted(HtmlUtils.htmlEscape(url), t.button);
        return render(locale, change ? t.change : t.verify, change ? t.changeIntro : t.verifyIntro,
            t.button + "\n" + url, action, t.lifetime + " " + t.ignore);
    }

    static Message code(String locale, boolean register, String code, boolean loopbackMailpit) {
        var t = copy(locale);
        String title = register ? t.register : t.reset;
        var mail = render(locale, title, t.codeInfo, code, codeHtml(code), t.codeExpiry + " " + t.ignore);
        // Legacy CI reads the subject from its loopback-only Mailpit instance.
        return loopbackMailpit ? new Message(title + "：" + code, mail.text, mail.html) : mail;
    }

    static Message changed(String locale) {
        var t = copy(locale);
        return render(locale, t.changed, t.changedInfo, "", "", "");
    }

    static Message passwordReset(String locale) {
        var t = copy(locale);
        return render(locale, t.passwordUpdated, t.passwordInfo, "", "", "");
    }

    static Message welcome(String locale) {
        var t = copy(locale);
        return render(locale, t.welcome, t.welcomeInfo, "", "", "");
    }

    static String codeHtml(String code) {
        return """
            <div style="margin:20px 0;padding:14px 8px;border-radius:8px;background:#eef5ef;text-align:center;font-size:28px;font-weight:700;letter-spacing:0.2em">%s</div>
            """.formatted(HtmlUtils.htmlEscape(code));
    }

    private static Message render(String locale, String title, String intro, String actionText, String action, String footer) {
        String text = title + "\n\n" + intro + (actionText.isEmpty() ? "" : "\n\n" + actionText)
            + (footer.isEmpty() ? "" : "\n\n" + footer);
        String html = """
            <!doctype html><html lang="%s"><head>
            <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
            <title>%s</title></head><body style="margin:0;background:#f8f6f0">
            <div style="max-width:480px;margin:0 auto;padding:28px 20px;color:#183d34;font:16px/1.55 -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
              <p style="margin:0;font-size:14px;font-weight:700;letter-spacing:0.08em">EXPENSE TRACKER</p>
              <h1 style="margin:18px 0;font-size:23px;line-height:1.3">%s</h1>
              <p>%s</p>
              %s
              <p style="margin:20px 0 0;color:#435850;font-size:14px">%s</p>
            </div></body></html>
            """.formatted(language(locale), HtmlUtils.htmlEscape(title), HtmlUtils.htmlEscape(title),
                HtmlUtils.htmlEscape(intro), action, HtmlUtils.htmlEscape(footer));
        return new Message(title, text, html);
    }
}
