import WidgetKit
import SwiftUI

// 主畫面小方塊：今天的上班狀態、上班進度與已賺金額。
// 資料來自記帳 App（WidgetSnapshot.swift），打開 App 或班表變動時更新。

struct PayEntry: TimelineEntry {
    let date: Date
    let state: ShiftState
}

struct PayProvider: TimelineProvider {
    func placeholder(in context: Context) -> PayEntry {
        PayEntry(date: .now, state: .upcoming(SamplePay.shift))
    }

    func getSnapshot(in context: Context, completion: @escaping (PayEntry) -> Void) {
        // 加入小工具時的預覽：沒有資料就用範例
        let data = SnapshotStore.load()
        let state = data.map { ShiftState.at(.now, shifts: $0.shifts, leaveDates: $0.leaveDates) }
        completion(PayEntry(date: .now, state: state ?? .working(SamplePay.shift, earnedCents: 15800)))
    }

    /// 未來 24 小時內「畫面會變」的時間點都先排好：上班前 1 小時、上班、每 15 分鐘的已賺金額、
    /// 下班前 30 分鐘、下班、隔天午夜。進度條由系統自己即時往前推，不需要額外的時間點。
    func getTimeline(in context: Context, completion: @escaping (Timeline<PayEntry>) -> Void) {
        let now = Date.now
        let data = SnapshotStore.load()
        let horizon = now.addingTimeInterval(24 * 60 * 60)

        var dates: Set<Date> = [now]
        if let shifts = data?.shifts {
            for shift in shifts {
                dates.insert(shift.start.addingTimeInterval(-ShiftState.soonInterval))
                dates.insert(shift.start)
                dates.insert(shift.end.addingTimeInterval(-ShiftState.lastStretch))
                dates.insert(shift.end)
                shift.points.forEach { dates.insert($0.at) }
            }
        }
        if let midnight = Calendar.current.nextDate(after: now, matching: DateComponents(hour: 0, minute: 0),
                                                    matchingPolicy: .nextTime) {
            dates.insert(midnight)
        }

        let entries = dates
            .filter { $0 >= now && $0 <= horizon }
            .sorted()
            .map { date in
                PayEntry(date: date, state: ShiftState.at(date, shifts: data?.shifts,
                                                          leaveDates: data?.leaveDates ?? []))
            }
        completion(Timeline(entries: entries, policy: .after(horizon)))
    }
}

// MARK: - 畫面

enum Money {
    static func aud(_ cents: Int) -> String {
        (Double(cents) / 100).formatted(.currency(code: "AUD").precision(.fractionLength(0...2)))
    }
}

struct PayWidgetView: View {
    let entry: PayEntry

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            content
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .containerBackground(.blue.gradient.opacity(0.15), for: .widget)
    }

    @ViewBuilder
    var content: some View {
        switch entry.state {
        case .noData:
            header("📱", "本週薪資")
            Spacer()
            Text("打開記帳 App 同步班表").font(.caption).foregroundStyle(.secondary)

        case let .working(shift, earnedCents):
            let lastStretch = shift.end.timeIntervalSince(entry.date) <= ShiftState.lastStretch
            header(lastStretch ? "🔥" : "💪", lastStretch ? "快下班了" : "上班中")
            ProgressView(timerInterval: shift.start...shift.end, countsDown: false) {
                EmptyView()
            } currentValueLabel: {
                EmptyView()
            }
            .tint(.green)
            Spacer(minLength: 0)
            Text("已賺").font(.caption2).foregroundStyle(.secondary)
            Text(Money.aud(earnedCents)).font(.title3).bold().minimumScaleFactor(0.6)
            Text("/ \(Money.aud(shift.grossCents)) · \(time(shift.end)) 下班")
                .font(.caption2).foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.7)

        case let .soon(shift):
            header("🏃", "準備上班")
            Spacer(minLength: 0)
            Text("\(time(shift.start)) 上班").font(.headline)
            Text(shift.start, style: .relative).font(.caption).foregroundStyle(.secondary)
            Text("預估 \(Money.aud(shift.grossCents))").font(.caption2).foregroundStyle(.secondary)

        case let .upcoming(shift):
            header("😴", "下一班")
            Spacer(minLength: 0)
            Text(shift.start, format: .dateTime.month(.defaultDigits).day().weekday(.abbreviated))
                .font(.caption).foregroundStyle(.secondary)
            Text("\(time(shift.start))–\(time(shift.end))").font(.headline).minimumScaleFactor(0.7)
            Text("預估 \(Money.aud(shift.grossCents))").font(.caption2).foregroundStyle(.secondary)

        case let .done(todayCents, next):
            header("🎉", "下班了")
            Spacer(minLength: 0)
            Text("今天賺了").font(.caption2).foregroundStyle(.secondary)
            Text(Money.aud(todayCents)).font(.title3).bold().minimumScaleFactor(0.6)
            nextLine(next)

        case let .leave(next):
            header("🌴", "今天請假")
            Spacer(minLength: 0)
            nextLine(next)

        case .none:
            header("🏖️", "還沒有排班")
            Spacer(minLength: 0)
            Text("在記帳 App 新增班表").font(.caption2).foregroundStyle(.secondary)
        }
    }

    func header(_ emoji: String, _ title: String) -> some View {
        HStack(spacing: 4) {
            Text(emoji)
            Text(title).font(.caption).bold()
        }
    }

    @ViewBuilder
    func nextLine(_ next: WidgetShift?) -> some View {
        if let next {
            Text("下一班 \(next.start.formatted(.dateTime.weekday(.abbreviated))) \(time(next.start))")
                .font(.caption2).foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.7)
        }
    }

    /// 24 小時制 HH:mm（與記帳 App 的班表時間相同）
    func time(_ date: Date) -> String { LocalTime.clock(date) }
}

struct PayWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "PayWidget", provider: PayProvider()) { entry in
            PayWidgetView(entry: entry)
        }
        .configurationDisplayName("今天的班")
        .description("上班狀態、進度與今天已賺的預估薪資")
        .supportedFamilies([.systemSmall])
    }
}

// MARK: - 預覽用範例

enum SamplePay {
    static var shift: WidgetShift {
        let start = Calendar.current.date(bySettingHour: 7, minute: 0, second: 0, of: .now)!
        let end = Calendar.current.date(bySettingHour: 15, minute: 30, second: 0, of: .now)!
        return WidgetShift(workDate: LocalTime.day(start), start: start, end: end, grossCents: 25500, points: [])
    }
}

#Preview(as: .systemSmall) {
    PayWidget()
} timeline: {
    let shift = SamplePay.shift
    PayEntry(date: .now, state: .noData)
    PayEntry(date: .now, state: .upcoming(shift))
    PayEntry(date: .now, state: .soon(shift))
    PayEntry(date: shift.start.addingTimeInterval(3 * 3600), state: .working(shift, earnedCents: 9000))
    PayEntry(date: shift.end.addingTimeInterval(-600), state: .working(shift, earnedCents: 25000))
    PayEntry(date: .now, state: .done(todayCents: 25500, next: shift))
    PayEntry(date: .now, state: .leave(next: shift))
    PayEntry(date: .now, state: .none)
}
