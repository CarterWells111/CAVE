import { CHAT_DAILY_LIMIT } from "@cave/contracts/v2";
import { Text } from "react-native";

import { useTheme } from "../../core/design/theme-provider";
import type { OverlayProps } from "../cave-bridge";

export function CaveQuota({ remaining }: Pick<OverlayProps, "remaining">) {
  const { color, typography } = useTheme();
  const percent = remaining === null || !Number.isFinite(remaining)
    ? null
    : Math.round(Math.min(CHAT_DAILY_LIMIT, Math.max(0, remaining)) * 100 / CHAT_DAILY_LIMIT);

  return (
    <Text
      accessibilityLabel={percent === null ? "今日对话额度待确认" : `今日对话额度剩余百分之${percent}`}
      style={[typography.label, { color: color.textSecondary, flexShrink: 1 }]}
    >
      {percent === null ? "今日额度待确认" : `今日剩余 ${percent}%`}
    </Text>
  );
}
