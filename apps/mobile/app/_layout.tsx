import { DarkTheme, DefaultTheme, Redirect, Stack, ThemeProvider as NavigationThemeProvider, usePathname } from "expo-router";
import Constants from "expo-constants";
import { type PropsWithChildren, useMemo, useState } from "react";

import { MotionPreferencesProvider } from "../src/core/design/motion-preferences";
import { useTheme } from "../src/core/design/theme-provider";
import { AccountProfileProvider } from "../src/features/account/runtime/AccountProfileProvider";
import { AccountPreferencesProvider } from "../src/features/account/runtime/AccountPreferencesProvider";
import { AuthProvider } from "../src/features/auth/runtime/AuthProvider";
import { createExpoAuthDependencies } from "../src/features/auth/runtime/expo-auth-dependencies";
import { CaveHost } from "../src/features/cave-bridge/CaveHost";
import { createExpoJourneyRuntime } from "../src/features/journey/runtime/default-journey-runtime";
import { JourneyRuntimeProvider } from "../src/features/journey/runtime/JourneyRuntimeProvider";
import { JournalAccessProvider } from "../src/features/journal/runtime/JournalAccessProvider";
import { OnboardingGate } from "../src/features/shell/ui/OnboardingGate";

// These nested stacks enforce their own screen-level gates. Keep account
// controls reachable even after revocation and never replace the navigator.
const publicOrNested = new Set([
  "index", "(tabs)", "journey", "auth", "settings", "underage-exit",
  // Retired links discard their payloads and redirect home.
  "journal", "cards", "reviews", "assistant", "assistant-history", "growth",
]);

function AcceptanceBoundary({ children }: PropsWithChildren) {
  if (__DEV__ && Constants.expoConfig?.extra?.environment === "acceptance" && Constants.expoConfig?.extra?.acceptanceTools === true) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- Metro removes this dev-only branch from release bundles.
    const { AcceptanceEntry } = require("../src/features/acceptance/AcceptanceEntry") as typeof import("../src/features/acceptance/AcceptanceEntry");
    return <AcceptanceEntry>{children}</AcceptanceEntry>;
  }
  return children;
}

function AuthBoundary({ children }: PropsWithChildren) {
  const dependencies = useMemo(createExpoAuthDependencies, []);
  return (
    <AuthProvider dependencies={dependencies}>
      <AccountPreferencesProvider>
        <JourneyRuntimeProvider createRuntime={createExpoJourneyRuntime}>
          <AccountProfileProvider>
            <JournalAccessProvider>{children}</JournalAccessProvider>
          </AccountProfileProvider>
        </JourneyRuntimeProvider>
      </AccountPreferencesProvider>
    </AuthProvider>
  );
}

function AppNavigator() {
  const { color, name } = useTheme();
  const pathname = usePathname();
  // Hold the exit screen for this app session, including subsequent deep links.
  const [underage, setUnderage] = useState(false);
  if (!underage && pathname === "/underage-exit") setUnderage(true);
  const navigationTheme = useMemo(() => {
    const base = name === "dark" ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: {
        ...base.colors, background: color.background, card: color.surface, text: color.text,
        border: color.border, primary: color.primary, notification: color.danger,
      },
    };
  }, [color, name]);
  return (
    <NavigationThemeProvider value={navigationTheme}>
      <CaveHost blocked={underage}>
        <Stack
          screenOptions={{ headerShown: false }}
          screenLayout={({ route, children }) => {
            if (underage && route.name !== "underage-exit") return <Redirect href="/underage-exit" />;
            return publicOrNested.has(route.name) ? children : <OnboardingGate>{children}</OnboardingGate>;
          }}
        />
      </CaveHost>
    </NavigationThemeProvider>
  );
}

export default function RootLayout() {
  return (
    <MotionPreferencesProvider>
      <AcceptanceBoundary>
        <AuthBoundary>
          <AppNavigator />
        </AuthBoundary>
      </AcceptanceBoundary>
    </MotionPreferencesProvider>
  );
}
