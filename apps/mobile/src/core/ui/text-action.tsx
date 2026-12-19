import { forwardRef, useState } from "react";
import { Pressable, Text, type View } from "react-native";

import { useTheme } from "../design/theme-provider";
import { useReducedMotion } from "../design/motion-preferences";

export type TextActionProps = {
  label: string;
  accessibilityLabel?: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  loadingLabel?: string;
  underlined?: boolean;
  testID?: string;
};

export const TextAction = forwardRef<View, TextActionProps>(function TextAction(
  { label, accessibilityLabel, onPress, disabled = false, loading = false, loadingLabel, underlined = false, testID },
  ref,
) {
  const theme = useTheme();
  const reducedMotion = useReducedMotion();
  const [focused, setFocused] = useState(false);
  const unavailable = disabled || loading;
  const inactive = disabled && !loading;
  const visibleLabel = loading && loadingLabel ? loadingLabel : label;
  return (
    <Pressable
      ref={ref}
      accessibilityLabel={accessibilityLabel ?? visibleLabel}
      accessibilityRole="button"
      accessibilityState={{ busy: loading, disabled: unavailable }}
      disabled={unavailable}
      onBlur={() => setFocused(false)}
      onFocus={() => setFocused(true)}
      onPress={() => { if (!unavailable) onPress(); }}
      style={({ pressed }) => ({
        alignItems: "center",
        alignSelf: "flex-start",
        backgroundColor: pressed ? theme.color.surfacePressed : "transparent",
        borderCurve: "continuous",
        borderRadius: theme.radius.label,
        flexShrink: 1,
        justifyContent: "center",
        maxWidth: "100%",
        minHeight: theme.size.minimumTouchTarget,
        minWidth: theme.size.minimumTouchTarget,
        opacity: pressed && !reducedMotion ? 0.82 : 1,
        outlineColor: theme.color.focus,
        outlineOffset: theme.border.focusOffset,
        outlineWidth: focused ? theme.border.focusWidth : 0,
        paddingHorizontal: theme.space.sm,
        paddingVertical: theme.space.sm,
      })}
      testID={testID}
    >
      <Text style={{ ...theme.typography.button, color: inactive ? theme.color.textSecondary : theme.color.primary, flexShrink: 1, flexWrap: "wrap", textDecorationLine: underlined ? "underline" : "none" }}>
        {visibleLabel}
      </Text>
      {loading && !loadingLabel ? <Text style={{ ...theme.typography.numericLabel, color: theme.color.textSecondary }}>加载中</Text> : null}
      {inactive ? <Text style={{ ...theme.typography.numericLabel, color: theme.color.textSecondary }}>不可用</Text> : null}
    </Pressable>
  );
});
