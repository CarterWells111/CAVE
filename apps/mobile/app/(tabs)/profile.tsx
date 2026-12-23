import { useRouter } from "expo-router";

import { Screen } from "../../src/core/ui/Screen";
import { useAccountProfile } from "../../src/features/account/runtime/AccountProfileProvider";
import { useCaveActions } from "../../src/features/cave-bridge";
import { backOrHome } from "../../src/features/shell/ui/safe-navigation";
import { ProfileScreen } from "../../src/features/shell/ui/ProfileScreen";

export default function ProfileRoute() {
  const router = useRouter();
  const account = useAccountProfile();
  const actions = useCaveActions();
  return <Screen contentSafeAreaTop>
    <ProfileScreen account={{
      status: account.status,
      ...(account.email === undefined ? {} : { email: account.email }),
      ...(account.profile === undefined ? {} : { profile: account.profile }),
      ...(account.status === "signedOut" ? { onSignIn: () => router.push({ pathname: "/auth/email", params: { returnTo: "/(tabs)/profile" } }) } : {}),
      ...(account.status === "error" ? { onRetry: account.retry } : {}),
    }}
      onBack={() => backOrHome(router)}
      onOpenSettings={() => router.push("/settings")}
      onOpenMemory={() => actions?.openMemory()}
      onOpenRooms={() => actions?.openRooms()}
    />
  </Screen>;
}
