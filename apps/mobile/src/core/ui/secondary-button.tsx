import { forwardRef, useState } from "react";
import { Pressable, Text, type View } from "react-native";

import { useTheme } from "../design/theme-provider";
import { useReducedMotion } from "../design/motion-preferences";

export type SecondaryButtonProps = {
  label: string;
  accessibilityLabel?: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  inline?: boolean;
  accent?: boolean;
  selected?: boolean;
  testID?: string;
};

export const SecondaryButton = forwardRef<View, SecondaryButtonProps>(function SecondaryButton(
  { label, accessibilityLabel, onPress, disabled = false, loading = false, inline = false, accent = false, selected, testID },
  ref,
) {
  const theme = useTheme();
  const reducedMotion = useReducedMotion();
  const [focused, setFocused] = useState(false);
  const unavailable = disabled || loading;
  const inactive = disabled && !loading;
  const highlighted = accent || selected;
  const labelColor = inactive ? theme.color.textSecondary : highlighted ? theme.color.onPrimary : theme.color.text;
  return (
    <Pressable
      ref={ref}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityRole="button"
      accessibilityState={{ busy: loading, disabled: unavailable, ...(selected !== undefined ? { selected } : {}) }}
      disabled={unavailable}
      onBlur={() => setFocused(false)}
      onFocus={() => setFocused(true)}
      onPress={() => { if (!unavailable) onPress(); }}
      style={({ pressed }) => ({
        alignItems: "center",
        backgroundColor: inactive ? theme.color.disabledFill
          : highlighted ? pressed ? theme.color.primaryPressed : theme.color.primary
          : pressed ? theme.color.surfacePressed : theme.color.surface,
        borderColor: inactive ? theme.color.border : highlighted ? theme.color.primary : theme.color.interactiveBorder,
        borderCurve: "continuous",
        borderRadius: inline ? theme.radius.pill : theme.radius.control,
        borderWidth: theme.border.width,
        flexDirection: "row",
        flexShrink: inline ? 0 : 1,
        flexWrap: inline ? "nowrap" : "wrap",
        gap: inline ? theme.space.xs : theme.space.sm,
        justifyContent: "center",
        maxWidth: "100%",
        minHeight: theme.size.secondaryActionHeight,
        minWidth: theme.size.minimumTouchTarget,
        opacity: pressed && !reducedMotion ? 0.82 : 1,
        outlineColor: theme.color.focus,
        outlineOffset: theme.border.focusOffset,
        outlineWidth: focused ? theme.border.focusWidth : 0,
        paddingHorizontal: inline && selected ? theme.space.sm : theme.space.md,
        paddingVertical: theme.space.compact,
        width: inline ? "auto" : "100%",
      })}
      testID={testID}
    >
      {selected ? <Text style={{ ...theme.typography.button, color: labelColor }}>✓</Text> : null}
      <Text numberOfLines={inline ? 1 : undefined} style={{ ...theme.typography.button, color: labelColor, flexShrink: 1, textAlign: "center" }}>
        {label}
      </Text>
      {loading ? <Text style={{ ...theme.typography.caption, color: labelColor }}>加载中</Text> : null}
      {inactive && !(inline && selected !== undefined) ? <Text style={{ ...theme.typography.caption, color: labelColor }}>不可用</Text> : null}
    </Pressable>
  );
});
