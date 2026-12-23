import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Pressable, Text, useWindowDimensions, View } from "react-native";

import { useTheme } from "../../../../core/design/theme-provider";
import { Button } from "../../../../core/ui/Button";
import { IconTextAction } from "../../../../core/ui/icon-text-action";
import { contentHorizontalPadding, useScreenScroll } from "../../../../core/ui/Screen";
import { TextAction } from "../../../../core/ui/text-action";
import { useEffectiveAddressPreference } from "../../../account/runtime/AccountPreferencesProvider";
import { CaveLogo } from "../../../cave-ai-ui/CaveLauncher";
import type { AddressPreference } from "../../domain/types";
import { FirstVisitBrand, heading } from "./first-visit";
import { PrefaceStatement } from "./preface-statement";

// Illustrations only. Topic selection lives for this screen's lifetime.
const topics = [
  {
    number: "01", title: "认识身体",
    question: "我有点紧张，怎么知道自己想不想继续？",
    reply: (address: string) => `可以先停一会儿，问问自己，如果不用顾虑对方的反应，${address}现在想做什么？`,
    memory: "听懂身体的感受",
  },
  {
    number: "03", title: "主动与接受拒绝",
    question: "我想靠近，又想慢一点，怎么说？",
    reply: () => "可以试着说，「我喜欢和你靠得近一点。今天我们先抱一会儿，好吗？」",
    memory: "按自己的节奏靠近",
  },
  {
    number: "06", title: "亲密之后，听听自己",
    question: "我想一个人静一静，会显得冷淡吗？",
    reply: (address: string) => `${address}可以告诉对方，「我很珍惜刚才的时间，现在想自己待一会儿，晚点再聊。」`,
    memory: "给自己一点独处时间",
  },
] as const;
type Topic = typeof topics[number];
type Step = 1 | 2 | 3;

function StepHeader({ step, onBack, onSkip, saving }: {
  step: Step;
  onBack(): void;
  onSkip(): void;
  saving: boolean;
}) {
  const { color, size, space } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const narrow = width / fontScale < 320;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm, minHeight: size.minimumTouchTarget }}>
      {step === 1 ? (narrow ? <CaveLogo size={28} /> : <FirstVisitBrand />) : (
        <IconTextAction iconOnly icon="chevron-back" label="返回" disabled={saving} onPress={onBack} />
      )}
      <View accessible accessibilityLabel={`第 ${step} 步，共 3 步`} style={{ flexDirection: "row", gap: 6 }}>
        {[1, 2, 3].map(index => (
          <View key={index} style={{ width: step === index ? 20 : 7, height: 5, borderRadius: 5, backgroundColor: step === index ? color.primary : color.borderSoft }} />
        ))}
      </View>
      {step === 3 ? <View style={{ width: size.minimumTouchTarget }} /> : <TextAction label="跳到声明" onPress={onSkip} />}
    </View>
  );
}

function TopicDeck({ topic, select, compact }: { topic: Topic; select(topic: Topic): void; compact: boolean }) {
  const { color, name, space, typography, radius, border } = useTheme();
  const { width } = useWindowDimensions();
  const [focus, setFocus] = useState<Topic | null>(null);
  return (
    <View style={{ flexGrow: 1, justifyContent: "center", gap: space.compact }}>
      {topics.map((item, index) => {
        const selected = topic === item;
        const badgeColor = index === 0 ? (name === "light" ? "#386154" : "#B4DCCB") : index === 1 ? color.primary : color.textSecondary;
        const badge = index === 0 ? (name === "light" ? "#E5EEE8" : "#263C35") : index === 1 ? color.surface : (name === "light" ? "#F0E8DC" : "#3B3532");
        return (
          <Pressable
            key={item.number}
            accessibilityRole="button"
            accessibilityLabel={item.title}
            accessibilityState={{ selected }}
            onPress={() => select(item)}
            onFocus={() => setFocus(item)}
            onBlur={() => setFocus(null)}
            style={({ pressed }) => ({
              flexDirection: "row", alignItems: "center", gap: width <= 330 ? space.sm : space.compact,
              padding: width <= 330 ? space.compact : 14, borderRadius: radius.lg,
              borderColor: selected ? color.primary : color.borderSoft, borderWidth: selected ? 1.5 : border.width,
              outlineColor: color.focus, outlineOffset: border.focusOffset, outlineWidth: focus === item ? border.focusWidth : 0,
              backgroundColor: pressed ? color.surfacePressed : selected ? color.surfaceAccent : color.surface,
            })}
          >
            <View style={{ backgroundColor: badge, minWidth: width <= 330 ? 32 : 39, minHeight: 44, borderRadius: 24, justifyContent: "center", alignItems: "center" }}>
              <Text style={{ ...heading, fontStyle: "italic", fontSize: 21, lineHeight: 29, color: badgeColor }}>{item.number}</Text>
            </View>
            <Text style={{ ...typography.cardTitle, fontSize: 16, color: color.text, flex: 1 }}>
              {compact ? item.title.replace("，", "，\n") : item.title}
            </Text>
            <Ionicons accessible={false} color={color.primary} size={20} name={selected ? "checkmark" : "chevron-forward"} />
          </Pressable>
        );
      })}
    </View>
  );
}

function ChatPreview({ topic, address }: { topic: Topic; address: string }) {
  const { color, typography, space, radius, name } = useTheme();
  const { width } = useWindowDimensions();
  const pine = name === "light" ? "#386154" : "#B4DCCB";
  return (
    <View style={{ flexGrow: 1, justifyContent: "center", gap: space.compact }}>
      <View style={{ backgroundColor: color.surface, borderWidth: 1, borderColor: color.borderSoft, borderRadius: radius.lg, gap: space.compact, padding: width <= 330 ? space.compact : space.md }}>
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ flexDirection: "row", alignItems: "center", gap: space.compact }}>
          <Ionicons name="people-outline" size={21} color={color.primary} />
          <Ionicons name="layers-outline" size={21} color={color.primary} />
          <Ionicons name="add" size={22} color={color.primary} style={{ marginLeft: "auto" }} />
        </View>
        <Text style={{ ...typography.body, fontSize: 15, color: color.text, alignSelf: "flex-end", maxWidth: "93%", backgroundColor: color.surfaceAccent, borderRadius: radius.md, borderBottomRightRadius: 4, paddingVertical: space.sm, paddingHorizontal: space.compact }}>
          {topic.question}
        </Text>
        <View style={{ gap: space.xs }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
            <CaveLogo size={26} />
            <Text style={{ ...typography.caption, color: color.primary, fontWeight: "600", flexShrink: 1 }}>内界 AI</Text>
          </View>
          <Text style={{ ...typography.body, fontSize: 15, color: color.text }}>{topic.reply(address)}</Text>
        </View>
        <View style={{ backgroundColor: name === "light" ? "#E5EEE8" : "#263C35", borderRadius: radius.md, padding: space.compact, gap: space.xs }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: space.xs }}>
            <Ionicons accessible={false} name="layers-outline" size={16} color={pine} />
            <Text style={{ ...typography.label, color: pine, flexShrink: 1 }}>记忆卡片 · 示例</Text>
          </View>
          <Text style={{ ...typography.button, fontSize: 15, color: pine }}>{topic.memory}</Text>
        </View>
      </View>
      <Text style={{ ...typography.caption, fontSize: 13, color: color.textSecondary, textAlign: "center" }}>
        登录后，点右下角的内界图标就能聊。{"\n"}这段示例不会保存。
      </Text>
    </View>
  );
}

export function PrefacePage({
  actionLabel,
  legacyAddress,
  onConfirm,
}: {
  actionLabel: string;
  legacyAddress?: AddressPreference | undefined;
  onConfirm(): void | Promise<void>;
  onSignIn?: (() => void) | undefined;
}) {
  const address = useEffectiveAddressPreference(legacyAddress);
  const { color, size, space, typography } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const textWidth = (Math.min(width, size.readableContentMax) - 2 * contentHorizontalPadding(width)) / fontScale;
  // Keep whole phrases together when enlarged text leaves fewer than nine title characters per line.
  const compact = textWidth < 9 * (heading.fontSize + heading.letterSpacing);
  const topicTitle = compact ? `${address}在意什么？` : `从${address}在意的事开始`;
  const exampleTitle = textWidth < 10 * (heading.fontSize + heading.letterSpacing)
    ? "有些话，\n先在这里试试"
    : "有些话，先在这里试试";
  const { scrollToTop } = useScreenScroll();
  const [step, setStep] = useState<Step>(1);
  const [previous, setPrevious] = useState<1 | 2>(1);
  const [topic, setTopic] = useState<Topic>(topics[1]);
  const [saving, setSaving] = useState(false);
  const go = (next: Step) => {
    if (saving) return;
    if (next === 3 && step !== 3) setPrevious(step);
    setStep(next);
    scrollToTop();
  };

  return (
    <View testID="journey-preface" style={{ flexGrow: 1, gap: space.card }}>
      <StepHeader step={step} saving={saving} onBack={() => go(step === 3 ? previous : 1)} onSkip={() => go(3)} />
      {step === 3 ? (
        <PrefaceStatement
          address={address}
          actionLabel={actionLabel}
          onConfirm={async () => {
            setSaving(true);
            try { await onConfirm(); } finally { setSaving(false); }
          }}
        />
      ) : (
        <>
          <View style={{ gap: space.sm }}>
            <Text style={{ ...typography.label, letterSpacing: 1.6, color: color.primary }}>{step === 1 ? "旅程" : "内界 AI"}</Text>
            <Text accessibilityRole="header" style={{ ...heading, color: color.text }}>
              {step === 1 ? topicTitle : exampleTitle}
            </Text>
            {step === 1 ? (
              <Text style={{ ...typography.caption, color: color.textSecondary }}>
                {compact ? "六段旅程，任选一个话题。" : "六段旅程，任选一个话题试试。"}
              </Text>
            ) : null}
          </View>
          {step === 1 ? <TopicDeck topic={topic} select={setTopic} compact={compact} /> : <ChatPreview topic={topic} address={address} />}
          <Button label={step === 1 ? "看看怎么聊" : "下一步"} onPress={() => go(step === 1 ? 2 : 3)} />
        </>
      )}
    </View>
  );
}
