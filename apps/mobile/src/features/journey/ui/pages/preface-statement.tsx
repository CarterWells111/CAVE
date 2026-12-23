import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { AccessibilityInfo, Text, View } from "react-native";

import { useTheme } from "../../../../core/design/theme-provider";
import { useEffectiveAddressPreference } from "../../../account/runtime/AccountPreferencesProvider";
import type { AddressPreference } from "../../domain/types";
import { JourneyAction } from "../components/JourneyAction";
import { FirstVisitBrand, heading } from "./first-visit";

const retryLabel = "保存失败，点此重试";

export function PrefaceStatement({ address: legacyAddress, actionLabel, onConfirm }: {
  address: Exclude<AddressPreference, null>;
  actionLabel: string;
  onConfirm(): void | Promise<void>;
}) {
  const address = useEffectiveAddressPreference(legacyAddress);
  const { color, space, typography } = useTheme();
  const body = { ...typography.body, color: color.text };
  const [failed, setFailed] = useState(false);
  const save = async () => {
    setFailed(false);
    try {
      await onConfirm();
    } catch {
      // Keep retry within the existing button, even at the very end of the scroll view.
      setFailed(true);
      AccessibilityInfo.announceForAccessibility(retryLabel);
    }
  };
  return (
    <>
      <View style={{ gap: space.sm }}>
        <FirstVisitBrand withLogo={false} />
        <Text accessibilityRole="header" style={{ ...heading, color: color.text }}>内界声明</Text>
      </View>
      <View style={{ flexGrow: 1, justifyContent: "center", gap: space.compact }}>
        <Text style={{ ...typography.cardTitle, color: color.primary }}>写给{address}</Text>
        <Text selectable style={body}>想靠近，又想慢一点，这两种感受可以同时存在。</Text>
        <Text selectable style={body}>身体的反应不等于同意。无论走到哪一步，{address}都可以停下、拒绝，或改变主意。</Text>
        <Text selectable style={body}>我们做内界，是想给{address}一个先听听自己的地方。愿{address}在这里找到自己的话，再决定要不要说给谁听。</Text>
        <Text style={{ ...typography.cardTitle, color: color.primary, textAlign: "right" }}>内界</Text>
      </View>
      <View style={{ borderTopWidth: 1, borderTopColor: color.borderSoft, paddingTop: space.md, gap: space.sm }}>
        <View style={{ flexDirection: "row", gap: space.sm }}>
          <Ionicons accessible={false} name="book-outline" size={17} color={color.primary} style={{ marginTop: 3 }} />
          <Text selectable style={{ ...typography.caption, flex: 1, color: color.textSecondary }}>
            内容用于自我探索与沟通练习，不能替代专业医疗或紧急支持。
          </Text>
        </View>
        <View style={{ flexDirection: "row", gap: space.sm }}>
          <Ionicons accessible={false} name="layers-outline" size={17} color={color.primary} style={{ marginTop: 3 }} />
          <Text selectable style={{ ...typography.caption, flex: 1, color: color.textSecondary }}>
            AI 会自动把值得记住的对话内容整理成卡片。{address}可以编辑、删除，或逐张关闭 AI 访问。
          </Text>
        </View>
      </View>
      <JourneyAction
        label={failed ? retryLabel : actionLabel}
        loadingLabel="正在进入旅程…"
        onAction={save}
      />
    </>
  );
}
