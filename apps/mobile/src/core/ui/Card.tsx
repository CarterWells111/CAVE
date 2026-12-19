import { View, type ViewProps } from "react-native";

import { useTheme } from "../design/theme-provider";

export type CardVariant = "default" | "muted" | "accent";

export type CardProps = ViewProps & {
  variant?: CardVariant;
};

export function Card({
  accessible = true,
  accessibilityRole = "summary",
  children,
  style,
  variant = "default",
  ...props
}: CardProps) {
  const theme = useTheme();
  const accent = variant === "accent";
  const muted = variant === "muted";
  return (
    <View
      {...props}
      accessible={accessible}
      accessibilityRole={accessibilityRole}
      style={[
        {
          backgroundColor: accent ? theme.color.surfaceAccent : muted ? theme.color.surfaceMuted : theme.color.surface,
          borderColor: accent ? theme.color.primary : muted ? theme.color.border : theme.color.borderSoft,
          borderCurve: "continuous",
          borderRadius: theme.radius.lg,
          borderStyle: muted ? "dashed" : "solid",
          borderWidth: accent ? theme.border.selectedWidth : theme.border.width,
          gap: theme.space.md,
          padding: accent ? theme.space.lg : theme.space.card,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}
