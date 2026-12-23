import { Ionicons } from "@expo/vector-icons";
import { useContext } from "react";
import { Image, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";

import { useTheme } from "../../core/design/theme-provider";
import type { OverlayProps } from "../cave-bridge";

// eslint-disable-next-line @typescript-eslint/no-require-imports -- Metro needs a static asset path.
const logo = require("../../../../../assets/brand/logo.png");

export function CaveLogo({ size }: { size: number }) {
  // Match the approved circular crop (122% image, 43% vertical position).
  const imageSize = size * 1.22;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, overflow: "hidden" }}>
      <Image
        accessible={false}
        fadeDuration={0}
        source={logo}
        style={{ width: imageSize, height: imageSize, left: -size * 0.11, top: -size * 0.22 * 0.43 }}
      />
    </View>
  );
}

export function CaveLauncher({ greeting, onDismissGreeting, onPanelChange, onLauncherHeight }: OverlayProps) {
  const { color, typography } = useTheme();
  const insets = useContext(SafeAreaInsetsContext);
  const { fontScale, height } = useWindowDimensions();
  const bottom = (insets?.bottom ?? 0) + 17;
  const availableHeight = height - bottom - (insets?.top ?? 0) - 32;
  const lines = Math.max(1, Math.floor(availableHeight / (typography.caption.lineHeight * fontScale)));
  const surface = { backgroundColor: color.surface, borderColor: color.borderSoft };

  return (
    <View
      testID="cave-launcher"
      onLayout={event => onLauncherHeight?.(event.nativeEvent.layout.height)}
      pointerEvents="box-none"
      style={[styles.row, { bottom, left: (insets?.left ?? 0) + 13, right: (insets?.right ?? 0) + 15 }]}
    >
      {greeting?.trim() ? (
        <View style={[styles.floating, surface, styles.bubble, { maxWidth: 238 * Math.max(fontScale, 1) }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={greeting}
            accessibilityHint="打开内界 AI"
            onPress={() => {
              onDismissGreeting();
              onPanelChange("half");
            }}
            style={({ pressed }) => [styles.invite, pressed && styles.pressed]}
          >
            <Text numberOfLines={lines} style={[typography.caption, { color: color.text }]}>{greeting}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="忽略问候"
            onPress={() => onDismissGreeting()}
            style={({ pressed }) => [styles.close, pressed && styles.pressed]}
          >
            <Ionicons name="close" size={18} color={color.textSecondary} />
          </Pressable>
        </View>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="内界 AI"
        onPress={() => onPanelChange("half")}
        style={({ pressed }) => [styles.floating, surface, styles.button, pressed && styles.pressed]}
      >
        <CaveLogo size={49} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    position: "absolute", flexDirection: "row", alignItems: "flex-end", justifyContent: "flex-end", gap: 7,
  },
  floating: {
    shadowColor: "#000", shadowOffset: { width: 0, height: 4 }, shadowRadius: 9, shadowOpacity: 0.15,
    elevation: 5, borderWidth: 1,
  },
  bubble: { flex: 1, flexDirection: "row", borderRadius: 17, borderBottomRightRadius: 5 },
  invite: { flex: 1, minHeight: 44, paddingLeft: 14, paddingVertical: 8, justifyContent: "center" },
  close: { width: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
  button: { width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center" },
  pressed: { opacity: 0.7 },
});
