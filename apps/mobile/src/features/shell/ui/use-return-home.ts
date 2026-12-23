import { useFocusEffect, useNavigationContainerRef, useRouter } from "expo-router";
import { useCallback } from "react";

type RootNavigation = NonNullable<ReturnType<typeof useNavigationContainerRef>["current"]>;

// Expo's replace changes only the current stack entry. The map may live in
// another (tabs) stack below a modal or a nested flow, under either URL.
function restoreMap(navigation: RootNavigation) {
  const container = navigation.getRootState();
  if (!container) return false;
  // Expo Router wraps the app layout in a slot navigator. Target the layout's
  // key so a reset never replaces the container or its unrelated screens.
  const root = container.routeNames.includes("(tabs)") ? container : container.routes[container.index]?.state;
  if (root?.stale !== false) return false;
  for (const [tabsIndex, tabs] of root.routes.entries()) {
    const stack = tabs.name === "(tabs)" ? tabs.state : undefined;
    if (stack?.stale !== false) continue;
    const mapIndex = stack.routes.findIndex(route => route.name === "index" || route.name === "journey");
    if (mapIndex < 0) continue;
    if (tabsIndex !== root.index || mapIndex !== stack.index) {
      // Pop only the screens above the original map, preserving keys and any earlier callers.
      navigation.resetRoot({
        ...root,
        index: tabsIndex,
        routes: [
          ...root.routes.slice(0, tabsIndex),
          { ...tabs, state: { ...stack, index: mapIndex, routes: stack.routes.slice(0, mapIndex + 1) } },
        ],
      });
    }
    return true;
  }
  return false;
}

export function useReturnHome() {
  const ref = useNavigationContainerRef();
  const router = useRouter();
  return useCallback(() => {
    if (!ref.current || !restoreMap(ref.current)) router.replace("/(tabs)");
  }, [ref, router]);
}

// Incoming links can also open a second map without invoking a button.
export function useUniqueHome() {
  const ref = useNavigationContainerRef();
  useFocusEffect(useCallback(() => {
    if (ref.current) restoreMap(ref.current);
  }, [ref]));
}

export function HomeRedirect() {
  const returnHome = useReturnHome();
  useFocusEffect(returnHome);
  return null;
}
