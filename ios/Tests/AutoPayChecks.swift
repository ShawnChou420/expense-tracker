// Run on macOS with the App source. All HTTP traffic is intercepted in this process.
import Foundation

private final class MemoryVault: AutoPayStorage {
    var value = AutoPayVault()
    var denyWrite = false
    func read() throws -> AutoPayVault { value }
    func save(_ state: AutoPayVault) throws {
        if denyWrite { throw AutoPayFailure.unlock }
        value = state
    }
    func clear() throws { value = AutoPayVault() }
}

private final class Stub: URLProtocol {
    static let token = "apd_" + String(repeating: "z", count: 32)
    static let code = "apc_" + String(repeating: "a", count: 32)
    static var events: [AutoPayEnvelope] = []
    static var nextStatus = 200
    static var nextBody: String?
    static var deviceID = UUID()
    static var beforeSend: ((AutoPayEnvelope) -> Void)?
    static var requestCount = 0

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}

    override func startLoading() {
        let url = request.url!
        precondition(url.host == "et.invalid" && url.scheme == "https")
        precondition(url.query == nil && request.httpMethod == "POST")
        precondition(request.value(forHTTPHeaderField: "Cookie") == nil)
        let credential = request.value(forHTTPHeaderField: "Authorization")
        var payload = request.httpBody ?? Data()
        if let stream = request.httpBodyStream {
            stream.open()
            defer { stream.close() }
            var chunk = [UInt8](repeating: 0, count: 1024)
            while stream.hasBytesAvailable {
                let count = stream.read(&chunk, maxLength: chunk.count)
                if count <= 0 { break }
                payload.append(chunk, count: count)
            }
        }
        let reply: String
        Self.requestCount += 1
        if url.path != "/api/autopay/pair" { precondition(credential == "Bearer " + Self.token) }
        switch url.path {
        case "/api/autopay/pair":
            precondition(credential == nil)
            precondition((try? JSONDecoder().decode([String:String].self, from: payload)) == ["code": Self.code])
            reply = "{\"deviceId\":\"\(Self.deviceID)\",\"token\":\"\(Self.token)\",\"testWithinMinutes\":10}"
        case "/api/autopay/test":
            precondition(String(decoding: payload, as: UTF8.self) == "{}")
            reply = #"{"ok":true,"result":"TESTED"}"#
        case "/api/autopay/events":
            guard let event = try? JSONDecoder().decode(AutoPayEnvelope.self, from: payload) else {
                preconditionFailure("Invalid event")
            }
            let keys = (try! JSONSerialization.jsonObject(with: payload) as! [String: Any]).keys
            let allowed = Set(["amountMinor", "currency", "eventId", "merchant", "occurredAt", "refund", "source"])
            precondition(Set(keys).isSubset(of: allowed))
            Self.beforeSend?(event)
            Self.events.append(event)
            reply = "{\"receipt\":\"\(UUID())\",\"result\":\"PENDING\"}"
        default: preconditionFailure("Unexpected route")
        }
        let status = Self.nextStatus
        let body = Self.nextBody ?? reply
        Self.nextStatus = 200
        Self.nextBody = nil
        guard status > 0 else {
            client?.urlProtocol(self, didFailWithError: URLError(.timedOut))
            return
        }
        let response = HTTPURLResponse(url: url, statusCode: status, httpVersion: nil, headerFields: nil)!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(body.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }
}

@main
struct AutoPayChecks {
    static func main() async throws {
        for bad in ["", "https://example.invalid", "http://example.invalid/api",
                    "https://u:p@example.invalid/api", "https://example.invalid/api?leak=1",
                    "https://example.invalid/api#x", "https://example.invalid/api/"] {
            precondition((try? AutoPayAPI.base(bad)) == nil)
        }
        func envelope(_ amount: String?, _ currency: String? = nil, _ merchant: String? = nil) throws -> AutoPayEnvelope {
            try AutoPayEnvelope(amount: amount, currency: currency, merchant: merchant, date: nil, refund: false)
        }
        let complete = try AutoPayEnvelope(amount: "AU$ 12.50", currency: "aud", merchant: " Cafe ",
                                            date: Date(timeIntervalSince1970: 1_800_000_000), refund: false)
        precondition(complete.amountMinor == 1250 && complete.currency == "AUD" && complete.merchant == "Cafe")
        precondition(complete.occurredAt?.hasSuffix("Z") == true && complete.source == "APPLE_WALLET")
        let partial = try envelope("$ 12,5")
        precondition(partial.amountMinor == 1250 && partial.currency == nil && partial.occurredAt == nil)
        let refund = try envelope("-US$1.01")
        precondition(refund.refund && refund.amountMinor == 101 && refund.currency == "USD")
        let merchantOnly = try envelope(nil, nil, "Store")
        precondition(merchantOnly.amountMinor == nil && merchantOnly.merchant == "Store")
        precondition((try? envelope("1 TWD"))?.currency == "TWD")
        precondition((try? envelope("1000000.00"))?.amountMinor == 100_000_000)
        for invalid in ["0", "1,000", "1.234", "NaN", "9e5", "9999999.99", "AUD 1 USD", "Card: xx1000"] {
            precondition((try? envelope(invalid)) == nil)
        }
        precondition((try? envelope("AU$1", "USD")) == nil)
        precondition((try? envelope(nil, "AUD")) == nil)
        for privateText in ["1234 1234 1234 1234", Stub.code, Stub.token, "https://secret.invalid", "Foo\nBar"] {
            precondition((try? envelope("10", "AUD", privateText)) == nil)
        }
        print("PASS input validation, amounts, currency conflicts, refunds, missing fields and redaction")

        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [Stub.self]
        let session = URLSession(configuration: configuration, delegate: AutoPayNoRedirect(), delegateQueue: nil)
        defer { session.invalidateAndCancel() }
        let api = AutoPayAPI(endpoint: try AutoPayAPI.base("https://et.invalid/api"), session: session)
        let vault = MemoryVault()
        let manager = AutoPayCoordinator()
        Stub.beforeSend = { event in precondition(vault.value.outbox.contains(event)) }
        func run(_ action: AutoPayAction) async throws {
            try await manager.run(action, storage: vault, api: api)
        }
        func fails(_ action: AutoPayAction, _ error: AutoPayFailure) async {
            do { try await run(action); preconditionFailure("unexpected success") }
            catch let actual as AutoPayFailure { precondition(error == actual) }
            catch { preconditionFailure("unexpected error type") }
        }
        await fails(.record(complete), .test)
        await fails(.link(Stub.token), .invalidCode)
        precondition(Stub.requestCount == 0)
        Stub.nextStatus = 400
        await fails(.link(Stub.code), .invalidCode)
        try await run(.link(Stub.code))
        precondition(vault.value.pending?.deviceId == Stub.deviceID && vault.value.active == nil)
        await fails(.record(complete), .test)
        Stub.nextStatus = 503
        await fails(.test, .test)
        try await run(.test)
        precondition(vault.value.pending == nil && vault.value.active?.deviceId == Stub.deviceID)
        precondition(Stub.events.isEmpty)
        print("PASS one-time exchange, scoped authorization, test gating and zero test entries")

        vault.denyWrite = true
        await fails(.record(complete), .unlock)
        vault.denyWrite = false
        precondition(Stub.events.isEmpty)
        Stub.nextStatus = 0
        await fails(.record(complete), .retry)
        precondition(vault.value.outbox == [complete])
        await fails(.link(Stub.code), .clearFirst)
        Stub.nextBody = "{}"
        await fails(.retry, .retry)
        try await run(.retry)
        precondition(Stub.events == [complete, complete, complete] && vault.value.outbox.isEmpty)
        try await run(.retry)
        precondition(Stub.events.count == 3)
        for _ in 1...5 {
            Stub.nextStatus = 429
            await fails(.record(try envelope("1")), .retry)
        }
        await fails(.record(complete), .full)
        try await run(.retry)
        precondition(vault.value.outbox.isEmpty)
        for (status, error) in [(400, AutoPayFailure.manual), (409, .conflict), (422, .manual)] {
            Stub.nextStatus = status
            await fails(.record(partial), error)
            precondition(vault.value.outbox.isEmpty)
        }
        print("PASS persist before sending, retry same ID, malformed receipts, bounded outbox and failures")

        let old = vault.value.active
        Stub.deviceID = UUID()
        try await run(.link(Stub.code))
        Stub.nextStatus = 401
        await fails(.test, .device)
        precondition(vault.value.active == old && vault.value.pending?.deviceId == Stub.deviceID)
        try await run(.test)
        precondition(vault.value.active?.deviceId == Stub.deviceID)
        Stub.nextStatus = 401
        await fails(.record(complete), .device)
        try await run(.clear)
        precondition(vault.value.active == nil && vault.value.pending == nil && vault.value.outbox.isEmpty)
        await fails(.retry, .test)
        print("PASS rotation, rejected credentials and local clear")
    }
}
