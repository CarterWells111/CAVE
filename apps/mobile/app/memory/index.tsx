import { useLocalSearchParams, useRouter } from "expo-router";

import { useAuth } from "../../src/features/auth/runtime/AuthProvider";
import { useAdultDeclaration } from "../../src/features/journey/runtime/JourneyRuntimeProvider";
import { MemoryGate, MemoryScreen } from "../../src/features/memory-ui/MemoryScreen";
import { backOrHome } from "../../src/features/shell/ui/safe-navigation";

export default function MemoryRoute() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  const auth = useAuth();
  const adult = useAdultDeclaration();
  const onBack = () => backOrHome(router);

  if (auth.status === "loading") return <MemoryGate onBack={onBack} loading />;
  if (!auth.accountId || (auth.status !== "signedIn" && auth.status !== "offline")) {
    return <MemoryGate onBack={onBack} message="登录后可以查看自己的记忆卡片和本机对话。"
      actionLabel="登录" onAction={() => router.replace({ pathname: "/auth/email", params: { returnTo: "/memory" } })} />;
  }
  if (adult.status !== "authorized") {
    return <MemoryGate onBack={onBack} message="查看记忆前，请先确认已满 18 岁。"
      actionLabel="确认年龄" onAction={() => router.replace({ pathname: "/journey/adult-gate", params: { entry: "memory" } })} />;
  }

  return <MemoryScreen key={auth.accountId} initialId={typeof id === "string" && id ? id : null} onBack={onBack} />;
}
