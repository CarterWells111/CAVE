import type { ComponentProps } from "react";
import { Platform } from "react-native";

import { lightTheme, type AppTheme } from "../../../core/design/theme";
import { ThemeScope } from "../../../core/design/theme-provider";
import { Button } from "../../../core/ui/Button";

const paper = "#FCF8F0";
const ink = "#302E29";
const secondary = "#686259";
const inset = "#F3EEE4";

// Keep the paper and body text warm. Interactive states inherit the app palette.
export const readingTheme: AppTheme = {
  ...lightTheme,
  color: {
    ...lightTheme.color,
    canvasBase: paper, canvasSoft: inset, canvasRaised: paper,
    surface: "#FFFCF6", surfaceRaised: inset, surfaceSubtle: inset,
    text: ink, textSecondary: secondary, textTertiary: secondary, textMuted: secondary,
    paperCanvas: paper, paperText: ink, paperSecondary: secondary,
    background: paper, surfaceAccent: inset,
    scrim: "rgba(36,31,23,0.34)", onPrimary: "#FFFFFF",
  },
  typography: {
    ...lightTheme.typography,
    body: { ...lightTheme.typography.body, fontSize: 17, lineHeight: 31 },
    heading: { ...lightTheme.typography.heading, fontSize: 21, lineHeight: 31 },
  },
  radius: { ...lightTheme.radius, sm: 6, md: 10, lg: 14, label: 6, control: 12, feature: 14 },
};

export const readingTitle = {
  fontFamily: Platform.select({ ios: "Songti SC Regular", default: "serif" }),
  fontWeight: "400" as const, fontSize: 27, lineHeight: 39, color: ink,
};

const buttonTheme: AppTheme = {
  ...readingTheme,
  color: { ...readingTheme.color, primary: lightTheme.color.primaryPressed, primaryPressed: "#3D1930" },
  radius: { ...readingTheme.radius, control: readingTheme.radius.pill },
};

export function ReadingButton(props: ComponentProps<typeof Button>) {
  return <ThemeScope value={buttonTheme}><Button {...props} /></ThemeScope>;
}
