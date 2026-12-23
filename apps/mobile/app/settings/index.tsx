import { useRouter } from "expo-router";
import { useState } from "react";

import { useThemePreference } from "../../src/core/design/theme-provider";
import { useAccountProfile } from "../../src/features/account/runtime/AccountProfileProvider";
import { useOptionalAuth } from "../../src/features/auth/runtime/AuthProvider";
import { SettingsScreen } from "../../src/features/shell/ui/SettingsScreen";
import { backOrHome } from "../../src/features/shell/ui/safe-navigation";

export default function SettingsRoute() {
  const auth = useOptionalAuth();
  const accountProfile = useAccountProfile();
  const router = useRouter();
  const { preference, resolvedTheme, saving, setPreference } =
    useThemePreference();
  // Remount on every account entry, including re-login to the same account.
  // Do not unmount on sign-out: local credential cleanup can still fail.
  const owner = auth?.accountId;
  const [scope, setScope] = useState({ owner, version: 0 });
  if (scope.owner !== owner) {
    setScope({ owner, version: owner === undefined ? scope.version : scope.version + 1 });
  }
  return (
    <SettingsScreen
      key={scope.version}
      account={{
        status: accountProfile.status,
        ...(accountProfile.email === undefined
          ? {}
          : { email: accountProfile.email }),
        ...(accountProfile.profile === undefined
          ? {}
          : { profile: accountProfile.profile }),
        ...(accountProfile.status === "signedOut"
          ? {
              onSignIn: () =>
                router.push({
                  pathname: "/auth/email",
                  params: { returnTo: "/(tabs)/profile" },
                }),
            }
          : {}),
        ...(accountProfile.status === "ready"
          ? {
              chooseAvatar: accountProfile.chooseAvatar,
              removeAvatar: accountProfile.removeAvatar,
              saveDisplayName: accountProfile.saveDisplayName,
            }
          : {}),
        ...(accountProfile.status === "error"
          ? { onRetry: accountProfile.retry }
          : {}),
        error: accountProfile.error,
      }}
      session={auth && {
        signedIn: auth.status === "signedIn" || auth.status === "offline",
        logout: auth.logout,
      }}
      appearancePreference={preference}
      appearanceSaving={saving}
      onOpenAccountPrivacy={() => router.push("/settings/account-privacy")}
      onAppearancePreferenceChange={setPreference}
      onBack={() => backOrHome(router)}
      onAdultRevoked={() => router.replace("/journey/adult-gate")}
      resolvedTheme={resolvedTheme}
    />
  );
}
