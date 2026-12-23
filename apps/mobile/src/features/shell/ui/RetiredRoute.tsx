import { Redirect } from "expo-router";

// Discard legacy deep-link parameters without mounting private screens or reading their data.
export default function RetiredRoute() {
  return <Redirect href="/(tabs)" />;
}
