import Foundation

// 記帳 App 寫進 App Group 的班表快照（格式見 src/domain/widgetSnapshot.js）。
// 金額是整數 cents；時間是裝置本地時間 YYYY-MM-DDTHH:mm，不帶時區。
// 已賺金額由 App 先算好（每 15 分鐘一點），這裡只挑對應的點顯示，不重新計薪。

struct WidgetSnapshot: Decodable {
    struct Point: Decodable {
        let at: String
        let earnedCents: Int
    }

    struct ShiftDTO: Decodable {
        let workDate: String
        let start: String
        let end: String
        let grossCents: Int
        let points: [Point]
    }

    let version: Int
    let generatedAt: String
    let shifts: [ShiftDTO]
    let leaveDates: [String]
}

/// 一個班（已轉成 Date）
struct WidgetShift {
    let workDate: String
    let start: Date
    let end: Date
    let grossCents: Int
    /// 依時間排序的「到這個時間點已賺多少」
    let points: [(at: Date, earnedCents: Int)]

    func earnedCents(at date: Date) -> Int {
        if date >= end { return grossCents }
        return points.last(where: { $0.at <= date })?.earnedCents ?? 0
    }
}

enum LocalTime {
    private static let formatter: DateFormatter = {
        let formatter = DateFormatter()
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = .current
        formatter.dateFormat = "yyyy-MM-dd'T'HH:mm"
        return formatter
    }()

    private static let dayFormatter: DateFormatter = {
        let formatter = DateFormatter()
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = .current
        formatter.dateFormat = "yyyy-MM-dd"
        return formatter
    }()

    private static let clockFormatter: DateFormatter = {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = .current
        formatter.dateFormat = "HH:mm"
        return formatter
    }()

    static func parse(_ text: String) -> Date? { formatter.date(from: text) }
    static func clock(_ date: Date) -> String { clockFormatter.string(from: date) }
    static func day(_ date: Date) -> String { dayFormatter.string(from: date) }
}

enum SnapshotStore {
    static let appGroup = "group.com.shawn.expensetracker"
    static let key = "widgetSnapshot"

    /// 還沒同步過（沒打開過 App）時回傳 nil
    static func load() -> (shifts: [WidgetShift], leaveDates: Set<String>)? {
        guard let json = UserDefaults(suiteName: appGroup)?.string(forKey: key),
              let data = json.data(using: .utf8),
              let snapshot = try? JSONDecoder().decode(WidgetSnapshot.self, from: data)
        else { return nil }
        return (shifts(from: snapshot), Set(snapshot.leaveDates))
    }

    static func shifts(from snapshot: WidgetSnapshot) -> [WidgetShift] {
        snapshot.shifts.compactMap { item in
            guard let start = LocalTime.parse(item.start), let end = LocalTime.parse(item.end) else { return nil }
            let points = item.points.compactMap { point -> (at: Date, earnedCents: Int)? in
                guard let at = LocalTime.parse(point.at) else { return nil }
                return (at, point.earnedCents)
            }
            return WidgetShift(workDate: item.workDate, start: start, end: end,
                               grossCents: item.grossCents, points: points)
        }
        .sorted { $0.start < $1.start }
    }
}

/// 某個時間點小工具要顯示的狀態（挑選順序與首頁 getFocusShift 相同）
enum ShiftState {
    case noData                                   // 還沒打開過 App
    case working(WidgetShift, earnedCents: Int)   // 上班中
    case soon(WidgetShift)                        // 1 小時內要上班
    case upcoming(WidgetShift)                    // 之後的班
    case done(todayCents: Int, next: WidgetShift?) // 今天的班都結束了
    case leave(next: WidgetShift?)                // 今天請假
    case none                                     // 沒有排班

    static let soonInterval: TimeInterval = 60 * 60
    static let lastStretch: TimeInterval = 30 * 60

    static func at(_ date: Date, shifts: [WidgetShift]?, leaveDates: Set<String>) -> ShiftState {
        guard let shifts else { return .noData }
        let today = LocalTime.day(date)

        // 1 正在上班
        if let current = shifts.first(where: { $0.start <= date && date < $0.end }) {
            return .working(current, earnedCents: current.earnedCents(at: date))
        }
        let upcoming = shifts.filter { $0.start > date }
        // 2 今天稍後的班
        if let later = upcoming.first(where: { LocalTime.day($0.start) == today }) {
            return later.start.timeIntervalSince(date) <= soonInterval ? .soon(later) : .upcoming(later)
        }
        // 3 今天已結束的班
        let finishedToday = shifts.filter { $0.end <= date && LocalTime.day($0.end) == today }
        if !finishedToday.isEmpty {
            return .done(todayCents: finishedToday.reduce(0) { $0 + $1.grossCents }, next: upcoming.first)
        }
        // 4 請假、之後最近的一班、沒有班
        if leaveDates.contains(today) { return .leave(next: upcoming.first) }
        if let next = upcoming.first {
            return next.start.timeIntervalSince(date) <= soonInterval ? .soon(next) : .upcoming(next)
        }
        return .none
    }
}
