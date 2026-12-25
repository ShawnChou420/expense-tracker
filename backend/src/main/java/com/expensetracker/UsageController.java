package com.expensetracker;

import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * 匿名的功能使用次數。不需登入，也不讀登入身分：會員或訪客由 App 自己標示，所以無法連到帳號。
 * IP 只以雜湊留在記憶體一分鐘，用來限制次數。
 */
@RestController
@RequestMapping("/api/usage")
public class UsageController {
    static final int MAX_PER_MINUTE = 20;

    private final UsageCounter usage;
    private final AutoPayThrottle throttle;

    UsageController(UsageCounter usage, AutoPayThrottle throttle) {
        this.usage = usage;
        this.throttle = throttle;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void record(HttpServletRequest request, @RequestBody Map<String, Object> body) {
        throttle.limit("usage", request.getRemoteAddr(), MAX_PER_MINUTE);
        if (!(body.get("items") instanceof List<?> items) || items.size() > UsageCounter.MAX_ITEMS)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "格式不正確");
        usage.add(Boolean.TRUE.equals(body.get("member")), items);
    }
}
