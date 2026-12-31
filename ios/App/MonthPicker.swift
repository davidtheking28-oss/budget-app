import SwiftUI

struct MonthPicker: View {
    @Environment(\.dismiss) private var dismiss
    @State private var shownYear: Int
    private let year: Int
    private let month: Int
    private let pick: (Int, Int) -> Void

    init(year: Int, month: Int, pick: @escaping (Int, Int) -> Void) {
        self.year = year
        self.month = month
        self.pick = pick
        _shownYear = State(initialValue: year)
    }

    var body: some View {
        VStack(spacing: 20) {
            HStack {
                step("chevron.backward", "שנה קודמת", -1)
                Spacer()
                Text(String(shownYear)).font(.title2.bold()).contentTransition(.numericText())
                Spacer()
                step("chevron.forward", "שנה הבאה", 1)
            }
            GlassEffectContainer(spacing: 10) {
                LazyVGrid(columns: Array(repeating: GridItem(spacing: 10), count: 3), spacing: 10) {
                    ForEach(0..<12, id: \.self) { index in
                        Button {
                            pick(shownYear, index)
                            dismiss()
                        } label: {
                            Text(monthNames[index])
                                .font(.body.weight(.medium))
                                .foregroundStyle(isCurrent(index) ? Color.white : Color.primary)
                                .frame(maxWidth: .infinity, minHeight: 48)
                                .contentShape(.capsule)
                        }
                        .buttonStyle(.plain)
                        .glassEffect(isCurrent(index) ? .regular.tint(.accentColor).interactive() : .regular.interactive(), in: .capsule)
                        .accessibilityAddTraits(isCurrent(index) ? .isSelected : [])
                    }
                }
            }
        }
        .padding(.horizontal, 24)
        .padding(.top, 28)
        .frame(maxHeight: .infinity, alignment: .top)
        .animation(.smooth(duration: 0.25), value: shownYear)
        .presentationDetents([.height(370)])
        .presentationDragIndicator(.visible)
    }

    private func isCurrent(_ index: Int) -> Bool { shownYear == year && index == month }

    private func step(_ symbol: String, _ label: String, _ delta: Int) -> some View {
        Button { shownYear += delta } label: {
            Image(systemName: symbol).font(.body.weight(.semibold)).frame(width: 30, height: 30)
        }
        .buttonStyle(.glass)
        .buttonBorderShape(.circle)
        .accessibilityLabel(label)
    }
}
