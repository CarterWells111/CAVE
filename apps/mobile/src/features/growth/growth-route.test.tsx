import { render, screen } from "@testing-library/react-native";
import GrowthRoute from "../../../app/growth";

const mockRedirect = jest.fn();
const mockStage = jest.fn();
const mockRead = jest.fn();
jest.mock("expo-router", () => ({
  useNavigationContainerRef: () => ({ current: null }),
  useFocusEffect: (callback: () => void) => jest.requireActual("react").useEffect(callback, [callback]),
  useRouter: () => ({ replace: mockRedirect }),
}));
jest.mock("../assistant/growth-review-entry", () => ({ stageGrowthReviewEntry: () => mockStage() }));
jest.mock("./use-growth-records", () => ({ useGrowthRecords: () => mockRead() }));

test("a stale growth link returns home without loading records or staging AI context", () => {
  render(<GrowthRoute />);
  expect(mockRedirect).toHaveBeenCalledWith("/(tabs)");
  expect(screen.queryByText(/成长/u)).toBeNull();
  expect(mockRead).not.toHaveBeenCalled();
  expect(mockStage).not.toHaveBeenCalled();
});
