import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useTheme } from "../../../core/design/theme-provider";
import {
  MAIN_TAB_DESTINATIONS,
  type LongTermDestination,
  type LongTermTab,
} from "./long-term-navigation";

export type { LongTermTab } from "./long-term-navigation";

export type LongTermBottomNavProps = Readonly<{
  activeTab?: LongTermTab | undefined;
  destinations?: ReadonlyArray<LongTermDestination> | undefined;
  disabled?: boolean | undefined;
  navigate: (tab: LongTermTab) => void;
}>;

export function LongTermBottomNav({
  activeTab,
  destinations = MAIN_TAB_DESTINATIONS,
  disabled = false,
  navigate,
}: LongTermBottomNavProps) {
  const theme = useTheme();
  const [focusedTab, setFocusedTab] = useState<LongTermTab | null>(null);
  return (
    <SafeAreaView
      edges={["bottom"]}
      style={{ backgroundColor: theme.color.surface }}
      testID="long-term-bottom-nav-safe-area"
    >
      <View
        accessibilityLabel="长期使用导航"
        testID="long-term-bottom-nav-content"
        style={{
          alignItems: "stretch",
          backgroundColor: theme.color.surface,
          borderTopColor: theme.color.borderSoft,
          borderTopWidth: theme.border.width,
          flexDirection: "row",
          gap: theme.space.xs,
          minHeight: theme.size.navigationHeight,
          paddingHorizontal: theme.space.sm,
          paddingVertical: theme.space.none
        }}
      >
        {destinations.map(({ icon, label, tab }) => {
          const selected = activeTab === tab;
          return (
            <Pressable
              accessibilityHint={`切换到${label}`}
              accessibilityLabel={label}
              accessibilityRole="tab"
              accessibilityState={{ disabled, selected }}
              disabled={disabled}
              key={tab}
              onBlur={() => setFocusedTab(null)}
              onFocus={() => setFocusedTab(tab)}
              onPress={() => navigate(tab)}
              style={({ pressed }) => ({
                alignItems: "center",
                backgroundColor: pressed ? theme.color.surfacePressed : theme.color.surface,
                borderCurve: "continuous",
                borderRadius: theme.radius.control,
                borderWidth: 0,
                flex: 1,
                justifyContent: "center",
                minHeight: theme.size.minimumTouchTarget,
                minWidth: theme.size.minimumTouchTarget,
                opacity: disabled ? 0.75 : 1,
                outlineColor: theme.color.focus,
                outlineOffset: -theme.border.focusOffset,
                outlineWidth: focusedTab === tab ? theme.border.focusWidth : 0,
              })}
            >
              <View
                style={{ alignItems: "center", paddingVertical: theme.space.xs, width: "100%" }}
                testID={`long-term-tab-content-${tab}`}
              >
                <View style={{ minHeight: theme.size.iconLarge, justifyContent: "center" }}>
                  <Ionicons
                    accessible={false}
                    color={selected ? theme.color.primary : theme.color.textSecondary}
                    name={icon}
                    size={selected ? theme.size.iconLarge : theme.size.icon}
                  />
                </View>
                <Text style={{ ...theme.typography.label, color: selected ? theme.color.primary : theme.color.textSecondary, flexShrink: 1, textAlign: "center", width: "100%" }}>
                  {label}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </View>
    </SafeAreaView>
  );
}
