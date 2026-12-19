import { useEffect, useRef, useState } from "react";
import { View } from "react-native";

import { useTheme } from "../../../../core/design/theme-provider";
import { ChoiceChip } from "../../../../core/ui/ChoiceChip";
import type { JourneyAction as JourneyActionCallback } from "../journey-ui-contracts";
import { JourneyStatusBanner } from "./JourneyStatusBanner";

export type JourneyChoiceProps = {
  label: string;
  selected: boolean;
  onSelect?: JourneyActionCallback | undefined;
  mode?: "single" | "multiple" | undefined;
  disabled?: boolean | undefined;
  accessibilityLabel?: string | undefined;
  testID?: string | undefined;
};

const GENERIC_ACTION_ERROR = "操作失败，请重试。";

export function JourneyChoice({
  label,
  selected,
  onSelect,
  mode = "multiple",
  disabled = false,
  accessibilityLabel,
  testID
}: JourneyChoiceProps) {
  const theme = useTheme();
  const inFlightRef = useRef(false);
  const mountedRef = useRef(true);
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");
  const loading = status === "loading";
  const unavailable = disabled || !onSelect || loading;
  const semantics = mode === "single" ? "radio" : "checkbox";

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      inFlightRef.current = false;
    };
  }, []);

  const settleStatus = (nextStatus: "idle" | "error") => {
    if (mountedRef.current) setStatus(nextStatus);
  };

  const handlePress = () => {
    if (inFlightRef.current || unavailable || !onSelect) return;

    inFlightRef.current = true;
    setStatus("loading");
    try {
      const result = onSelect();
      if (result && typeof result.then === "function") {
        void Promise.resolve(result)
          .then(() => settleStatus("idle"))
          .catch(() => settleStatus("error"))
          .finally(() => {
            inFlightRef.current = false;
          });
        return;
      }
      settleStatus("idle");
    } catch {
      settleStatus("error");
    }
    inFlightRef.current = false;
  };

  return (
    <View style={{ gap: theme.space.sm }}>
      <ChoiceChip
        accessibilityLabel={accessibilityLabel ?? label}
        disabled={disabled || !onSelect}
        label={label}
        loading={loading}
        onPress={handlePress}
        scaleOnPress
        selected={selected}
        semantics={semantics}
        {...(testID !== undefined ? { testID } : {})}
      />
      {status === "error" ? (
        <JourneyStatusBanner message={GENERIC_ACTION_ERROR} tone="error" />
      ) : null}
    </View>
  );
}
