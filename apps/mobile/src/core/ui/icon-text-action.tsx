import { Ionicons } from "@expo/vector-icons";
import { type ComponentProps, forwardRef, useState } from "react";
import { Pressable, Text, type View } from "react-native";

import { useTheme } from "../design/theme-provider";

export type IconTextActionProps = {
  icon: ComponentProps<typeof Ionicons>["name"];
  label: string;
  onPress(): void;
  disabled?: boolean;
  loading?: boolean;
  testID?: string;
  iconOnly?: boolean;
};

export const IconTextAction = forwardRef<View, IconTextActionProps>(function IconTextAction({
  disabled = false,
  icon,
  label,
  loading = false,
  onPress,
  testID,
  iconOnly = false,
}: IconTextActionProps, ref) {
  const theme = useTheme();
  const [focused, setFocused] = useState(false);
  const unavailable = disabled || loading;
  const color = disabled && !loading ? theme.color.disabledText : theme.color.primary;

  return (
    <Pressable
      ref={ref}
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ busy: loading, disabled: unavailable }}
      disabled={unavailable}
      onBlur={() => setFocused(false)}
      onFocus={() => setFocused(true)}
      onPress={onPress}
      style={({ pressed }) => ({
        alignItems: "center",
        backgroundColor: pressed ? theme.color.surfacePressed : iconOnly ? theme.color.surface : "transparent",
        borderCurve: "continuous",
        borderRadius: iconOnly ? theme.radius.pill : theme.radius.label,
        flexDirection: "row",
        flexShrink: iconOnly ? 0 : 1,
        gap: theme.space.xs,
        justifyContent: "center",
        minHeight: theme.size.minimumTouchTarget,
        minWidth: theme.size.minimumTouchTarget,
        outlineColor: theme.color.focus,
        outlineOffset: theme.border.focusOffset,
        outlineWidth: focused ? theme.border.focusWidth : 0,
        paddingHorizontal: theme.space.sm,
        paddingVertical: theme.space.sm,
      })}
      testID={testID}
    >
      <Ionicons accessible={false} color={color} name={icon} size={iconOnly ? theme.size.iconLarge : theme.size.icon} />
      {!iconOnly ? <Text style={{ ...theme.typography.button, color, flexShrink: 1 }}>
        {label}
      </Text> : null}
    </Pressable>
  );
});
