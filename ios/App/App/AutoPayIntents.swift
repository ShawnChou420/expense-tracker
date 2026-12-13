import Foundation

// Only this typed envelope leaves the phone. No raw trigger, account, card, URL or device data.
struct AutoPayEnvelope: Codable, Equatable {
    let eventId: UUID
    let source: String
    let occurredAt: String?
    let amountMinor: Int?
    let currency: String?
    let merchant: String?
    let refund: Bool

    init(amount: String?, currency: String?, merchant: String?, date: Date?, refund: Bool) throws {
        let name = merchant?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let unsafe = #"(?i)[\p{Cc}\p{Cf}\p{Cs}]|(?:\d[ -]?){12,}|\b(?:apd|apc|qe|etp)_[a-z0-9]{20,}|\bBearer\s|://"#
        guard name.utf16.count <= 120, name.range(of: unsafe, options: .regularExpression) == nil else {
            throw AutoPayFailure.manual
        }
        var code = currency?.trimmingCharacters(in: .whitespacesAndNewlines).uppercased() ?? ""
        guard code.isEmpty || code.wholeMatchOfPattern("[A-Z]{3}") else { throw AutoPayFailure.manual }
        let raw = amount?.trimmingCharacters(in: .whitespacesAndNewlines).uppercased() ?? ""
        guard !raw.isEmpty || !name.isEmpty, raw.utf16.count <= 36 else { throw AutoPayFailure.manual }
        var cents: Int?
        var negative = false
        if !raw.isEmpty {
            // A dollar sign alone is ambiguous. Never round, infer AUD or strip grouping separators.
            let grammar = #"^([+-]?)\s*(AU\$|A\$|US\$|\$|[A-Z]{3})?\s*([0-9]{1,7})(?:[.,]([0-9]{1,2}))?\s*([A-Z]{3})?$"#
            let pattern = try NSRegularExpression(pattern: grammar)
            guard let match = pattern.firstMatch(in: raw, range: NSRange(raw.startIndex..., in: raw))
                else { throw AutoPayFailure.manual }
            func part(_ i: Int) -> String {
                guard let range = Range(match.range(at: i), in: raw) else { return "" }
                return String(raw[range])
            }
            let symbol = ["A$": "AUD", "AU$": "AUD", "US$": "USD", "$": ""]
            for supplied in [symbol[part(2)] ?? part(2), part(5)] where !supplied.isEmpty {
                guard code.isEmpty || code == supplied else { throw AutoPayFailure.manual }
                code = supplied
            }
            guard let whole = Int(part(3)), let fraction = Int((part(4) + "00").prefix(2)) else {
                throw AutoPayFailure.manual
            }
            let value = whole * 100 + fraction
            guard (1...100_000_000).contains(value) else { throw AutoPayFailure.manual }
            cents = value
            negative = part(1) == "-"
        }
        self.eventId = UUID()
        self.source = "APPLE_WALLET"
        self.occurredAt = date.map { ISO8601DateFormatter().string(from: $0) }
        self.amountMinor = cents
        self.currency = code.isEmpty ? nil : code
        self.merchant = name.isEmpty ? nil : name
        self.refund = refund || negative
    }
}

private extension String {
    func wholeMatchOfPattern(_ pattern: String) -> Bool {
        range(of: "\\A" + pattern + "\\z", options: .regularExpression) != nil
    }
}

enum AutoPayFailure: Error, LocalizedError {
    case configuration, unlock, invalidCode, device, manual, retry, test, full, clearFirst, busy, conflict, pairing

    var errorDescription: String? {
        switch self {
        case .configuration: return String(localized: "Install a configured Expense Tracker app or enter the purchase manually.")
        case .unlock: return String(localized: "Unlock this phone. Check the inbox before retrying.")
        case .invalidCode: return String(localized: "Use a fresh one-time code from ET AutoPay.")
        case .device: return String(localized: "Check device access in ET AutoPay. Review unsent purchases before clearing this phone.")
        case .manual: return String(localized: "No usable transaction. Check your bank history and enter the purchase manually.")
        case .retry: return String(localized: "Check the inbox first. Run Retry ET AutoPay to resend the same transaction.")
        case .test: return String(localized: "Run Test ET AutoPay on this phone before recording.")
        case .full: return String(localized: "No space for this purchase. Enter it manually and retry earlier purchases.")
        case .clearFirst: return String(localized: "Retry unsent purchases first or revoke access and clear this phone.")
        case .busy: return String(localized: "Another action is running. Check the inbox and try again.")
        case .conflict: return String(localized: "Review this transaction in ET AutoPay before adding it again.")
        case .pairing: return String(localized: "Check the linked devices, revoke any untested link and request a new code.")
        }
    }
}

struct AutoPayKey: Codable, Equatable {
    let deviceId: UUID
    let token: String
}

struct AutoPayVault: Codable {
    var active: AutoPayKey?
    var pending: AutoPayKey?
    var outbox: [AutoPayEnvelope] = []
}

protocol AutoPayStorage {
    func read() throws -> AutoPayVault
    func save(_ value: AutoPayVault) throws
    func clear() throws
}

protocol AutoPayTransport {
    func pair(_ code: String) async throws -> AutoPayKey
    func test(_ key: AutoPayKey) async throws
    func deliver(_ event: AutoPayEnvelope, with key: AutoPayKey) async throws
}

struct AutoPayAPI: AutoPayTransport {
    let endpoint: URL
    let session: URLSession

    static func base(_ value: String?) throws -> URL {
        guard let value = value, let parts = URLComponents(string: value),
              parts.scheme == "https", parts.user == nil, parts.password == nil,
              let host = parts.host, !host.isEmpty, parts.query == nil, parts.fragment == nil,
              parts.percentEncodedPath == "/api", let url = parts.url
        else { throw AutoPayFailure.configuration }
        return url
    }

    private func post<T: Encodable>(_ operation: String, _ body: T, token: String? = nil) async throws -> Data {
        var request = URLRequest(url: endpoint.appendingPathComponent("autopay").appendingPathComponent(operation))
        request.httpMethod = "POST"
        request.timeoutInterval = 8
        request.httpShouldHandleCookies = false
        request.addValue("application/json", forHTTPHeaderField: "Content-Type")
        if let token = token { request.addValue("Bearer " + token, forHTTPHeaderField: "Authorization") }
        let encoder = JSONEncoder()
        encoder.outputFormatting = .sortedKeys
        request.httpBody = try encoder.encode(body)
        do {
            let (data, response) = try await session.data(for: request)
            guard let http = response as? HTTPURLResponse, http.url == request.url, data.count <= 4096 else {
                throw AutoPayFailure.retry
            }
            switch http.statusCode {
            case 200..<300: return data
            case 400 where operation == "pair": throw AutoPayFailure.invalidCode
            case 400, 422: throw AutoPayFailure.manual
            case 401, 403: throw AutoPayFailure.device
            case 409: throw AutoPayFailure.conflict
            default: throw AutoPayFailure.retry
            }
        } catch let known as AutoPayFailure {
            throw known
        } catch {
            throw AutoPayFailure.retry
        }
    }

    func pair(_ code: String) async throws -> AutoPayKey {
        do {
            let data = try await post("pair", ["code": code])
            let key = try JSONDecoder().decode(AutoPayKey.self, from: data)
            guard key.token.wholeMatchOfPattern("apd_[a-zA-Z0-9]{32}") else { throw AutoPayFailure.pairing }
            return key
        } catch AutoPayFailure.invalidCode {
            throw AutoPayFailure.invalidCode
        } catch {
            // A lost response may have consumed the code. Do not retry the exchange automatically.
            throw AutoPayFailure.pairing
        }
    }

    func test(_ key: AutoPayKey) async throws {
        struct Result: Decodable { let ok: Bool; let result: String }
        let data = try await post("test", [String: String](), token: key.token)
        guard let result = try? JSONDecoder().decode(Result.self, from: data),
              result.ok, result.result == "TESTED" else { throw AutoPayFailure.test }
    }

    func deliver(_ event: AutoPayEnvelope, with key: AutoPayKey) async throws {
        struct Receipt: Decodable { let receipt: UUID; let result: String }
        let data = try await post("events", event, token: key.token)
        guard let result = try? JSONDecoder().decode(Receipt.self, from: data),
              ["BOOKED", "PENDING"].contains(result.result) else { throw AutoPayFailure.retry }
    }
}

final class AutoPayNoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

enum AutoPayAction {
    case link(String), test, record(AutoPayEnvelope), retry, clear
}

actor AutoPayCoordinator {
    private var busy = false

    func run(_ action: AutoPayAction, storage: AutoPayStorage, api: AutoPayTransport) async throws {
        // Actor methods can interleave at 'await'. Protect a read/modify/write sequence across requests.
        guard !busy else { throw AutoPayFailure.busy }
        busy = true
        defer { busy = false }
        if case .clear = action { try storage.clear(); return }
        var state = try storage.read()
        switch action {
        case .clear: return
        case .link(let input):
            let code = input.trimmingCharacters(in: .whitespacesAndNewlines)
            guard code.wholeMatchOfPattern("apc_[a-zA-Z0-9]{32}") else { throw AutoPayFailure.invalidCode }
            guard state.outbox.isEmpty else { throw AutoPayFailure.clearFirst }
            state.pending = try await api.pair(code)
            try storage.save(state)
        case .test:
            guard let key = state.pending ?? state.active else { throw AutoPayFailure.device }
            do { try await api.test(key) }
            catch AutoPayFailure.device { throw AutoPayFailure.device }
            catch { throw AutoPayFailure.test }
            if state.pending != nil {
                state.active = key
                state.pending = nil
                try storage.save(state)
            }
        case .record, .retry:
            guard state.pending == nil, let key = state.active else { throw AutoPayFailure.test }
            if case .record(let event) = action {
                guard state.outbox.count < 5 else { throw AutoPayFailure.full }
                state.outbox.append(event)
                // Persist the stable ID and original envelope BEFORE the first network attempt.
                try storage.save(state)
            }
            let deliveries: [AutoPayEnvelope]
            if case .record(let event) = action { deliveries = [event] }
            else { deliveries = state.outbox }
            for event in deliveries {
                do {
                    try await api.deliver(event, with: key)
                } catch AutoPayFailure.manual {
                    state.outbox.removeAll { $0.eventId == event.eventId }
                    try storage.save(state)
                    throw AutoPayFailure.manual
                } catch AutoPayFailure.conflict {
                    state.outbox.removeAll { $0.eventId == event.eventId }
                    try storage.save(state)
                    throw AutoPayFailure.conflict
                }
                state.outbox.removeAll { $0.eventId == event.eventId }
                try storage.save(state)
            }
        }
    }
}

#if os(iOS)
import Security
import AppIntents

// No access group or sync. This is never exposed to the Capacitor web view, Widgets or Shortcuts.
private struct AutoPayKeychain: AutoPayStorage {
    let endpoint: URL
    private var query: [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: (Bundle.main.bundleIdentifier ?? "ExpenseTracker") + ".autopay.v3",
            kSecAttrAccount as String: endpoint.absoluteString,
            kSecAttrSynchronizable as String: false
        ]
    }

    func read() throws -> AutoPayVault {
        var request = query
        request[kSecReturnData as String] = true
        request[kSecMatchLimit as String] = kSecMatchLimitOne
        var item: CFTypeRef?
        let result = SecItemCopyMatching(request as CFDictionary, &item)
        if result == errSecItemNotFound { return AutoPayVault() }
        guard result == errSecSuccess, let data = item as? Data,
              let value = try? JSONDecoder().decode(AutoPayVault.self, from: data)
        else { throw AutoPayFailure.unlock }
        return value
    }

    func save(_ value: AutoPayVault) throws {
        let attributes: [String: Any] = [
            kSecValueData as String: try JSONEncoder().encode(value),
            kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        ]
        var result = SecItemUpdate(query as CFDictionary, attributes as CFDictionary)
        if result == errSecItemNotFound {
            let item = query.merging(attributes) { _, new in new }
            result = SecItemAdd(item as CFDictionary, nil)
        }
        guard result == errSecSuccess else { throw AutoPayFailure.unlock }
    }

    func clear() throws {
        let result = SecItemDelete(query as CFDictionary)
        guard result == errSecSuccess || result == errSecItemNotFound else { throw AutoPayFailure.unlock }
    }
}

private enum AutoPayRuntime {
    static let coordinator = AutoPayCoordinator()
    static let session: URLSession = {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.urlCache = nil
        configuration.httpCookieStorage = nil
        configuration.urlCredentialStorage = nil
        configuration.timeoutIntervalForResource = 10
        return URLSession(configuration: configuration, delegate: AutoPayNoRedirect(), delegateQueue: nil)
    }()

    static func run(_ action: AutoPayAction) async throws {
        // No dynamic URL input. Only a trusted app build can select the API host.
        let base = try AutoPayAPI.base(Bundle.main.object(forInfoDictionaryKey: "ETAutoPayAPIBase") as? String)
        try await coordinator.run(action, storage: AutoPayKeychain(endpoint: base),
                                  api: AutoPayAPI(endpoint: base, session: session))
    }
}

@available(iOS 16.0, *)
struct AutoPayLinkIntent: AppIntent {
    static var title: LocalizedStringResource = "Link ET AutoPay"
    static var authenticationPolicy: IntentAuthenticationPolicy { .requiresLocalDeviceAuthentication }

    @Parameter(title: "One-time pairing code") var code: String?

    func perform() async throws -> some IntentResult & ProvidesDialog {
        // Always prompt at execution. A shared shortcut must never pin a pairing code.
        let input = try await $code.requestValue("Paste the one-time code from your ledger.")
        try await AutoPayRuntime.run(.link(input))
        return .result(dialog: "Linked. Run Test ET AutoPay within ten minutes.")
    }
}

@available(iOS 16.0, *)
struct AutoPayTestIntent: AppIntent {
    static var title: LocalizedStringResource = "Test ET AutoPay"
    static var authenticationPolicy: IntentAuthenticationPolicy { .requiresLocalDeviceAuthentication }

    func perform() async throws -> some IntentResult & ProvidesDialog {
        try await AutoPayRuntime.run(.test)
        return .result(dialog: "Connected. No purchase was recorded.")
    }
}

@available(iOS 16.0, *)
struct AutoPayRecordIntent: AppIntent {
    static var title: LocalizedStringResource = "Record ET AutoPay"
    static var authenticationPolicy: IntentAuthenticationPolicy { .requiresLocalDeviceAuthentication }

    @Parameter(title: "Amount") var amount: String?
    @Parameter(title: "Currency code") var currency: String?
    @Parameter(title: "Merchant") var merchant: String?
    @Parameter(title: "Transaction time") var date: Date?
    @Parameter(title: "Refund", default: false) var refund: Bool

    func perform() async throws -> some IntentResult {
        let event = try AutoPayEnvelope(amount: amount, currency: currency,
                                        merchant: merchant, date: date, refund: refund)
        try await AutoPayRuntime.run(.record(event))
        // Do not echo the amount, merchant or receipt on the lock screen.
        return .result()
    }
}

@available(iOS 16.0, *)
struct AutoPayRetryIntent: AppIntent {
    static var title: LocalizedStringResource = "Retry ET AutoPay"
    static var authenticationPolicy: IntentAuthenticationPolicy { .requiresLocalDeviceAuthentication }

    func perform() async throws -> some IntentResult & ProvidesDialog {
        try await AutoPayRuntime.run(.retry)
        return .result(dialog: "No unsent purchases remain. Check your ledger and inbox.")
    }
}

@available(iOS 16.0, *)
struct AutoPayClearIntent: AppIntent {
    static var title: LocalizedStringResource = "Clear ET AutoPay"
    static var authenticationPolicy: IntentAuthenticationPolicy { .requiresLocalDeviceAuthentication }

    @Parameter(title: "Clear ET AutoPay") var confirmed: Bool?

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let warning: IntentDialog = "Delete this phone’s key and all unsent purchases? Revoke access in your ledger too."
        guard try await $confirmed.requestConfirmation(for: true, dialog: warning) else {
            throw CancellationError()
        }
        try await AutoPayRuntime.run(.clear)
        return .result(dialog: "Cleared on this phone. Check device access in ET AutoPay.")
    }
}
#endif
