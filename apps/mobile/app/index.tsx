import { useReturnHome } from "../src/features/shell/ui/use-return-home";
import { useEffect } from "react";
import { StartupScreen } from "../src/core/ui/StartupScreen";

export default function IndexRoute() {
  const returnHome = useReturnHome();

  useEffect(returnHome, [returnHome]);

  return <StartupScreen />;
}
