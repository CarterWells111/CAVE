import { useRouter } from "expo-router";

import { useOptionalAuth } from "../../src/features/auth/runtime/AuthProvider";
import {
  useAdultDeclaration,
  useOptionalJourneyRuntime,
} from "../../src/features/journey/runtime/JourneyRuntimeProvider";
import { AccountPrivacyScreen } from "../../src/features/shell/ui/AccountPrivacyScreen";
import { backOrHome } from "../../src/features/shell/ui/safe-navigation";

export default function AccountPrivacyRoute() {
  const runtime = useOptionalJourneyRuntime();
  const auth = useOptionalAuth();
  const adult = useAdultDeclaration();
  const router = useRouter();
  return (
    <AccountPrivacyScreen
      signedIn={auth?.status === "signedIn" || auth?.status === "offline"}
      onSignIn={() =>
        router.push({
          pathname: "/auth/email",
          params: { returnTo: "/(tabs)/profile" },
        })
      }
      onLogout={
        auth === null
          ? undefined
          : async () => {
              await auth.logout();
              router.replace("/settings");
            }
      }
      onDeleteAccount={() => router.push("/auth/delete-account")}
      deletion={
        runtime === null && adult.deleteAllData === undefined
          ? undefined
          : {
              deleteAllData: async () => {
                await auth?.clearLocalSession();
                if (runtime !== null) await runtime.deleteAllData();
                else await adult.deleteAllData?.();
                router.replace("/(tabs)");
              },
              onContinue: () => router.replace("/(tabs)"),
            }
      }
      onBack={() => backOrHome(router)}
    />
  );
}
