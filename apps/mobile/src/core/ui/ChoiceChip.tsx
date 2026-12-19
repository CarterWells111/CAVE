import { useState } from "react";
import { Pressable, Text } from "react-native";

import { useTheme } from "../design/theme-provider";
import { useReducedMotion } from "../design/motion-preferences";

type ChoiceChipProps = {
  label: string;
  accessibilityLabel?: string;
  onPress: () => void;
  selected: boolean;
  semantics: "checkbox" | "radio";
  disabled?: boolean;
  loading?: boolean;
  scaleOnPress?: boolean;
  testID?: string;
};

export function ChoiceChip({
  label,
  accessibilityLabel,
  onPress,
  selected,
  semantics,
  disabled = false,
  loading = false,
  scaleOnPress = false,
  testID
}: ChoiceChipProps) {
  const theme = useTheme();
  const reducedMotion = useReducedMotion();
  const [focused, setFocused] = useState(false);
  const marker = semantics === "checkbox" ? (selected ? "✓" : "□") : selected ? "●" : "○";
  const inactive = disabled && !loading;
  const unavailable = disabled || loading;
  const hasCustomLabel = accessibilityLabel !== undefined && accessibilityLabel !== label;
  const state = {
    checked: selected,
    disabled: unavailable,
    ...(loading ? { busy: true } : {}),
    ...(semantics === "radio" ? { selected } : {}),
  };
  // Keep the same space for the text when the selected outline thickens.
  const extraBorder = selected ? theme.border.selectedWidth - theme.border.width : 0;

  return (
    <Pressable
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityRole={semantics}
      accessibilityState={state}
      disabled={unavailable}
      onBlur={() => setFocused(false)}
      onFocus={() => setFocused(true)}
      onPress={onPress}
      style={({ pressed }) => ({
        alignItems: "center",
        alignSelf: "stretch",
        backgroundColor: inactive
          ? theme.color.surfaceMuted
          : pressed
            ? theme.color.surfacePressed
            : selected
              ? theme.color.surfaceAccent
              : theme.color.surface,
        borderColor: selected ? theme.color.primary : theme.color.border,
        borderCurve: "continuous",
        borderRadius: theme.radius.control,
        borderWidth: selected ? theme.border.selectedWidth : theme.border.width,
        flexDirection: "row",
        gap: theme.space.compact,
        maxWidth: "100%",
        minHeight: 56,
        minWidth: theme.size.minimumTouchTarget,
        opacity: pressed ? (reducedMotion ? 0.9 : 0.82) : 1,
        outlineColor: theme.color.focus,
        outlineOffset: theme.border.focusOffset,
        outlineWidth: focused ? theme.border.focusWidth : 0,
        paddingHorizontal: theme.space.md - extraBorder,
        paddingVertical: theme.space.compact - extraBorder,
        ...(scaleOnPress && !reducedMotion ? { transform: [{ scale: pressed ? 0.98 : 1 }] } : {}),
        width: "100%"
      })}
      testID={testID}
    >
      <Text
        style={{ ...theme.typography.button, color: selected ? theme.color.primary : theme.color.textSecondary,
          minWidth: theme.size.icon, textAlign: "center" }}
      >
        {marker}
      </Text>
      <Text
        accessibilityElementsHidden={hasCustomLabel}
        importantForAccessibility={hasCustomLabel ? "no-hide-descendants" : "auto"}
        style={{
          ...theme.typography.body,
          color: inactive ? theme.color.textMuted : theme.color.text,
          flex: 1,
          flexShrink: 1,
          flexWrap: "wrap",
          maxWidth: "100%"
        }}
      >
        {label}
      </Text>
      {unavailable ? (
        <Text style={{ ...theme.typography.caption, color: theme.color.textSecondary, maxWidth: "40%" }}>
          {loading ? "正在更新" : "不可用"}
        </Text>
      ) : null}
    </Pressable>
  );
}
