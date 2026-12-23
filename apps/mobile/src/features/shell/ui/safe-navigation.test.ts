import { backOrHome, loginReturnDestination } from "./safe-navigation";

test("cold-start back falls back to public home", () => {
  const router = { canGoBack: () => false, back: jest.fn(), replace: jest.fn() };
  backOrHome(router);
  expect(router.replace).toHaveBeenCalledWith("/(tabs)");
  expect(router.back).not.toHaveBeenCalled();
});

test("back respects existing navigation history", () => {
  const router = { canGoBack: () => true, back: jest.fn(), replace: jest.fn() };
  backOrHome(router);
  expect(router.back).toHaveBeenCalledTimes(1);
  expect(router.replace).not.toHaveBeenCalled();
});

test.each(["/memory", "/(tabs)/ai", "/(tabs)/rooms", "/(tabs)/profile", "/rooms/mine", "/join?invite=opaque_token-1234567890"])(
  "accepts supported local login return destination %s", destination => expect(loginReturnDestination(destination)).toBe(destination),
);

test.each([undefined, [["/memory"]], "/settings", "/growth", "/journal", "/journal/new", "/journal/private/edit", "/(tabs)/journal",
  "/reviews", "/cards/old", "/memory?draft=text", "/memory/secret", "/(tabs)/ai?report=text", "/(tabs)/rooms#bad",
  "https://example.com/memory", "//example.com/memory", "/memory/../settings", "/memory/%2e%2e", "/memory/%2Fsettings", "/memory/%", "/memory\\new"])(
  "rejects retired and unsupported return route %s", input => expect(loginReturnDestination(input)).toBeNull(),
);
