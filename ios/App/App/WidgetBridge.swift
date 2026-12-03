import Capacitor
import WidgetKit

/// 主畫面小工具同步（JS 端：src/services/widgetBridge.js）。
/// JS 已經用 src/domain/widgetSnapshot.js 整理好快照（JSON 字串），這裡只負責寫進 App Group、
/// 再通知小工具重畫；不在原生端重新計薪。
@objc(WidgetBridgePlugin)
public class WidgetBridgePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "WidgetBridgePlugin"
    public let jsName = "WidgetBridge"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "saveSnapshot", returnType: CAPPluginReturnPromise)
    ]

    /// 主 App 與小工具共用的 App Group（兩個 target 的 Signing & Capabilities 都要勾同一個）
    static let appGroup = "group.com.shawn.expensetracker"
    static let snapshotKey = "widgetSnapshot"

    @objc func saveSnapshot(_ call: CAPPluginCall) {
        guard let json = call.getString("json") else {
            call.reject("missing json")
            return
        }
        guard let defaults = UserDefaults(suiteName: Self.appGroup) else {
            call.reject("App Group unavailable")
            return
        }
        defaults.set(json, forKey: Self.snapshotKey)
        WidgetCenter.shared.reloadAllTimelines()
        call.resolve()
    }
}

/// 註冊 App 內自己寫的外掛；Main.storyboard 的 view controller 指向這個類別。
class MainViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(WidgetBridgePlugin())
    }
}
