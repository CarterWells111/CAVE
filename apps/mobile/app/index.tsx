import { useRouter } from "expo-router";
import { useEffect } from "react";
import { StartupScreen } from "../src/core/ui/StartupScreen";

export default function IndexRoute() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/(tabs)");
  }, [router]);

  return <StartupScreen />;
}
