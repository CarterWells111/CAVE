import { forwardRef, useState } from "react";
import type { AccessibilityRole, AccessibilityState } from "react-native";
import { Pressable, Text, type View } from "react-native";

import { useTheme } from "../design/theme-provider";
import { useReducedMotion } from "../design/motion-preferences";

type ButtonProps = {
  label: string;
  onPress: () => void;
  accessibilityLabel?: string | undefined;
  disabled?: boolean | undefined;
  loading?: boolean | undefined;
  loadingLabel?: string;
  role?: AccessibilityRole | undefined;
  selected?: boolean | undefined;
  state?: AccessibilityState | undefined;
  testID?: string | undefined;
};

export const Button = forwardRef<View, ButtonProps>(function Button({
  label,
  onPress,
  accessibilityLabel,
  disabled = false,
  loading = false,
  loadingLabel,
  role = "button",
  selected,
  state,
  testID
}: ButtonProps, ref) {
  const theme = useTheme();
  const reducedMotion = useReducedMotion();
  const [focused, setFocused] = useState(false);
  const unavailable = disabled || loading;
  const inactive = disabled && !loading;
  const labelColor = inactive ? theme.color.text : theme.color.onPrimary;
  const visibleLabel = loading && loadingLabel ? loadingLabel : label;
  const accessibilityState: AccessibilityState = {
    ...state,
    busy: loading,
    disabled: unavailable
  };

  if (selected !== undefined) {
    accessibilityState.selected = selected;
    if (role === "checkbox" || role === "radio") {
      accessibilityState.checked = selected;
    }
  }

  return (
    <Pressable
      ref={ref}
      accessibilityLabel={accessibilityLabel ?? visibleLabel}
      accessibilityRole={role}
      accessibilityState={accessibilityState}
      disabled={unavailable}
      onBlur={() => setFocused(false)}
      onFocus={() => setFocused(true)}
      onPress={() => {
        if (!unavailable) {
          onPress();
        }
      }}
      style={({ pressed }) => ({
        alignItems: "center",
        backgroundColor: inactive
          ? theme.color.disabledFill
          : pressed && !loading
            ? theme.color.primaryPressed
            : theme.color.primary,
        borderColor: inactive ? theme.color.border : theme.color.primary,
        borderCurve: "continuous",
        borderRadius: theme.radius.control,
        borderWidth: selected ? theme.border.selectedWidth : theme.border.width,
        flexDirection: "row",
        flexShrink: 1,
        flexWrap: "wrap",
        gap: theme.space.sm,
        justifyContent: "center",
        maxWidth: "100%",
        minHeight: theme.size.primaryActionHeight,
        minWidth: theme.size.minimumTouchTarget,
        opacity: loading ? 1 : inactive ? 0.8 : pressed ? (reducedMotion ? 0.9 : 0.82) : 1,
        outlineColor: theme.color.focus,
        outlineOffset: theme.border.focusOffset,
        outlineWidth: focused ? theme.border.focusWidth : 0,
        paddingHorizontal: theme.space.md,
        paddingVertical: theme.space.compact,
        width: "100%"
      })}
      testID={testID}
    >
      <Text
        style={{
          ...theme.typography.button,
          color: labelColor,
          flexShrink: 1,
          flexWrap: "wrap",
          maxWidth: "100%",
          textAlign: "center"
        }}
      >
        {visibleLabel}
      </Text>
      {loading && !loadingLabel ? (
        <Text
          style={{
            ...theme.typography.caption,
            color: theme.color.onPrimary,
            flexShrink: 1,
            flexWrap: "wrap",
            textAlign: "center"
          }}
        >
          加载中
        </Text>
      ) : null}
      {inactive ? (
        <Text style={{ ...theme.typography.caption, color: labelColor, flexShrink: 1 }}>
          不可用
        </Text>
      ) : null}
      {selected ? (
        <Text style={{ ...theme.typography.caption, color: labelColor, flexShrink: 1 }}>
          ✓ 已选中
        </Text>
      ) : null}
    </Pressable>
  );
});
