import { fireEvent, render, screen } from "@testing-library/react-native";
import { Text } from "react-native";

import { darkTheme, lightTheme } from "../../../core/design/theme";
import { ThemeScope, useTheme } from "../../../core/design/theme-provider";
import { SAMPLE_JOURNEYS } from "../catalog";
import { SampleJourneyScreen } from "./sample-journey-screen";

function OutsideReader() {
  const theme = useTheme();
  return <Text style={{ color: theme.color.text }}>地图</Text>;
}

it.each([lightTheme, darkTheme])("isolates warm paper and solid purple actions from the $name app theme", (theme) => {
  const journey = SAMPLE_JOURNEYS[0]!;
  render(
    <ThemeScope value={theme}>
      <OutsideReader />
      <SampleJourneyScreen journey={journey} onExit={jest.fn()} />
    </ThemeScope>,
  );
  expect(screen.getByText("地图")).toHaveStyle({ color: theme.color.text });
  expect(screen.getByTestId("screen-container")).toHaveStyle({ backgroundColor: "#FCF8F0" });
  expect(screen.getByTestId("screen-fixed-header")).toHaveStyle({ backgroundColor: "#FCF8F0" });
  expect(screen.getByText(journey.pages[0].title)).toHaveStyle({ color: "#302E29", fontSize: 27 });
  expect(screen.getByText(journey.pages[0].body)).toHaveStyle({ color: "#302E29", fontSize: 17, lineHeight: 31 });
  expect(screen.getByText("退出旅程")).toHaveStyle({ color: lightTheme.color.primary });
  const next = screen.getByRole("button", { name: "下一页" });
  expect(next).toHaveStyle({ backgroundColor: lightTheme.color.primaryPressed });
  fireEvent.press(next);
  expect(screen.getByText(journey.pages[1].body)).toHaveStyle({ color: "#302E29" });
  expect(screen.getByRole("button", { name: "下一页" })).toHaveStyle({ backgroundColor: lightTheme.color.primaryPressed });
});
