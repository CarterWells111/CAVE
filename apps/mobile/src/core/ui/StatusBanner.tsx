import { useEffect, useState } from "react";
import { AccessibilityInfo, Pressable, Text, View } from "react-native";

import { useTheme } from "../design/theme-provider";

type StatusVariant = "info" | "success" | "warning" | "error";

type StatusBannerProps = {
  accessibilityLabel?: string | undefined;
  message: string;
  variant: StatusVariant;
  actionLabel?: string;
  onAction?: () => void;
  testID?: string;
};

export function StatusBanner({
  accessibilityLabel,
  message,
  variant,
  actionLabel,
  onAction,
  testID
}: StatusBannerProps) {
  const theme = useTheme();
  const statusPresentation: Record<
    StatusVariant,
    { backgroundColor: string; icon: string; tone: string }
  > = {
    info: { backgroundColor: theme.color.surfaceMuted, icon: "ⓘ", tone: theme.color.textSecondary },
    success: { backgroundColor: theme.color.surfaceMuted, icon: "✓", tone: theme.color.success },
    warning: { backgroundColor: theme.color.surfaceMuted, icon: "!", tone: theme.color.warning },
    error: { backgroundColor: theme.color.dangerSurface, icon: "×", tone: theme.color.error },
  };
  const [actionFocused, setActionFocused] = useState(false);
  const presentation = statusPresentation[variant];
  const isError = variant === "error";

  useEffect(() => {
    if (process.env.EXPO_OS === "ios") {
      AccessibilityInfo.announceForAccessibility(message);
    }
  }, [message, variant]);

  return (
    <View
      style={{
        backgroundColor: presentation.backgroundColor,
        borderColor: isError ? theme.color.safetyMuted : theme.color.borderSoft,
        borderCurve: "continuous",
        borderRadius: theme.radius.md,
        borderWidth: theme.border.width,
        gap: theme.space.sm,
        paddingHorizontal: theme.space.md,
        paddingVertical: theme.space.compact
      }}
      testID={testID}
    >
      <View
        accessible
        accessibilityLabel={accessibilityLabel ?? `${presentation.icon} ${message}`}
        accessibilityLiveRegion={isError ? "assertive" : "polite"}
        role={isError ? "alert" : "status"}
        style={{ alignItems: "flex-start", flexDirection: "row", gap: theme.space.sm }}
      >
        <Text
          style={{ ...theme.typography.heading, color: presentation.tone, minWidth: theme.size.icon, textAlign: "center" }}
        >
          {presentation.icon}
        </Text>
        <Text selectable style={{ ...theme.typography.body, color: theme.color.text, flex: 1 }}>
          {message}
        </Text>
      </View>
      {actionLabel && onAction ? (
        <Pressable
          accessibilityLabel={actionLabel}
          accessibilityRole="button"
          onBlur={() => setActionFocused(false)}
          onFocus={() => setActionFocused(true)}
          onPress={onAction}
          style={({ pressed }) => ({
            alignItems: "center",
            alignSelf: "flex-start",
            backgroundColor: pressed ? theme.color.surfacePressed : theme.color.surface,
            borderColor: theme.color.interactiveBorder,
            borderCurve: "continuous",
            borderRadius: theme.radius.md,
            borderWidth: theme.border.width,
            justifyContent: "center",
            maxWidth: "100%",
            minHeight: theme.size.minimumTouchTarget,
            minWidth: theme.size.minimumTouchTarget,
            opacity: pressed ? 0.82 : 1,
            outlineColor: theme.color.focus,
            outlineOffset: theme.border.focusOffset,
            outlineWidth: actionFocused ? theme.border.focusWidth : 0,
            paddingHorizontal: theme.space.md
          })}
        >
          <Text style={{ ...theme.typography.button, color: theme.color.text }}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
