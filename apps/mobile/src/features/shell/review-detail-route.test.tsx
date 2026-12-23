import { render, screen } from "@testing-library/react-native";
import ReviewDetailRoute from "../../../app/reviews/[id]";
import TopicRoute from "../../../app/reviews/topic/[id]";
import SavedCardRoute from "../../../app/cards/[id]";
import AssistantRoute from "../../../app/assistant";
import HistoryRoute from "../../../app/assistant-history";

const mockRedirect = jest.fn();
jest.mock("expo-router", () => ({
  useNavigationContainerRef: () => ({ current: null }),
  useFocusEffect: (callback: () => void) => jest.requireActual("react").useEffect(callback, [callback]),
  useRouter: () => ({ replace: mockRedirect }),
}));
const mockRead = jest.fn();
jest.mock("../journey/runtime/JourneyRuntimeProvider", () => ({
  useJourneyRuntime: () => mockRead(),
  useOptionalJourneyRuntime: () => mockRead(),
}));
jest.mock("../assistant/AssistantHistoryProvider", () => ({ useAssistantHistorySession: () => mockRead() }));

test.each([ReviewDetailRoute, TopicRoute, SavedCardRoute, AssistantRoute, HistoryRoute])(
  "retired detail route %# cannot read private content, mutate history or open the old AI",
  (Route) => {
    jest.clearAllMocks();
    render(<Route />);
    expect(mockRedirect).toHaveBeenCalledWith("/(tabs)");
    expect(mockRead).not.toHaveBeenCalled();
    expect(screen.queryByRole("button")).toBeNull();
  },
);
