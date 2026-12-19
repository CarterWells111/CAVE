import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { Dimensions } from "react-native";
import { darkTheme } from "../../core/design/theme";
import { GrowthChart } from "./growth-chart";

test("keeps axis labels in normal flow with large text on narrow displays", () => {
  const original = Dimensions.get("window");
  const now = new Date(2026, 9, 23, 12);
  act(() => Dimensions.set({ window: { ...original, width: 320, fontScale: 2.5 } }));
  try {
    render(<GrowthChart now={now} data={{
      events: [{ metric: "journal", id: "entry", at: now.toISOString() }], notes: [], undatedAiTurns: 0,
    }} />);
    const plot = screen.getByTestId("growth-plot-area");
    fireEvent(plot, "layout", { nativeEvent: { layout: { width: 180 } } });
    expect(plot).toHaveStyle({ marginVertical: darkTheme.typography.numericLabel.lineHeight * 2.5 / 2 });
    const graph = screen.getByRole("image", { name: /1周活动折线图，记录手记1篇/u });
    expect(graph).not.toHaveStyle({ overflow: "hidden" });
    for (const text of ["4", "2", "0", "10/17", "10/20", "10/23"]) {
      const label = within(graph).getByText(text);
      expect(label).not.toHaveStyle({ position: "absolute" });
      expect(label.props.numberOfLines).toBeUndefined();
    }
  } finally {
    act(() => Dimensions.set({ window: original }));
  }
});
