import SwiftUI

enum AppTab: String, CaseIterable {
    case dashboard, transactions, budget, analytics, add

    var title: String {
        switch self {
        case .dashboard: "ראשי"
        case .transactions: "תזרים"
        case .budget: "סיכום"
        case .analytics: "משימות"
        case .add: "רשום הוצאה"
        }
    }

    var symbol: String {
        switch self {
        case .dashboard: "house"
        case .transactions: "list.bullet"
        case .budget: "creditcard"
        case .analytics: "checklist"
        case .add: "plus.circle.fill"
        }
    }
}

struct PageState: Decodable, Equatable {
    var page = "dashboard"
    var year = 2027
    var month = 0
    var badge = false
    var theme = "system"
    var blocked = true
    var mode: String?
}

struct ConfirmRequest: Identifiable {
    let id = UUID()
    let title: String
    let message: String
    let confirm: String
    let cancel: String?
    let danger: Bool
    let reply: (Bool) -> Void
}

struct SharedFile: Identifiable {
    let url: URL
    var id: URL { url }
}

let monthNames = ["ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני", "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר"]
