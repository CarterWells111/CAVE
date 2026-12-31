import { useState } from "react";
import { Alert, Image, Linking, Modal, Pressable, ScrollView, Text, View } from "react-native";

import { useTheme } from "../../../core/design/theme-provider";
import { IconTextAction } from "../../../core/ui/icon-text-action";
import type { EnglishSource } from "../catalog";
import { acknowledgeEnglishPrompt, shouldShowEnglishPrompt } from "../english-source-preference";
import { ReadingButton } from "./reading-theme";

// Apple iPhone User Guide, https://support.apple.com/zh-cn/guide/iphone/iph1fbef4daa/ios
// eslint-disable-next-line @typescript-eslint/no-require-imports
const safari = require("../../../../assets/safari-page-menu.png");

function SafariMenuExample() {
  const theme = useTheme();
  // Show the same 440 × 129 region of the 489 × 1008 screenshot at any text size.
  return (
    <View style={{ gap: theme.space.xs }}>
      <View style={{ width: "100%", aspectRatio: 440 / 129, overflow: "hidden", borderRadius: theme.radius.control }}>
        <Image
          accessibilityRole="image"
          accessibilityLabel="Safari 地址栏截图。网址左边的页面菜单按钮，上方是一个小方框，下方有两条横线。"
          source={safari}
          style={{
            position: "absolute", width: `${489 / 440 * 100}%`, height: `${1008 / 129 * 100}%`,
            left: `${-24 / 440 * 100}%`, top: `${-839 / 129 * 100}%`,
          }}
        />
        <View style={{
          position: "absolute", left: "22.5%", top: "41%", width: "13%", aspectRatio: 1,
          borderWidth: 3, borderColor: theme.color.primary, borderRadius: 99,
        }} />
      </View>
      <Text style={{ ...theme.typography.caption, color: theme.color.textSecondary }}>截图来自 Apple《iPhone 使用手册》</Text>
    </View>
  );
}

function EnglishSourcePrompt({ source, onClose, onConfirm }: {
  source: EnglishSource;
  onClose(): void;
  onConfirm(remember: boolean): void;
}) {
  const theme = useTheme();
  const [remember, setRemember] = useState(false);
  const body = { ...theme.typography.body, color: theme.color.text };
  return (
    <Modal transparent visible onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: theme.color.scrim, justifyContent: "center", padding: theme.space.md }}>
        <View
          accessibilityViewIsModal
          onAccessibilityEscape={onClose}
          style={{
            alignSelf: "center", width: "100%", maxWidth: 405, maxHeight: "90%",
            backgroundColor: theme.color.canvasRaised, borderRadius: theme.radius.feature, overflow: "hidden",
          }}
        >
          <ScrollView contentContainerStyle={{ padding: theme.space.card, gap: theme.space.compact }}>
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <Text accessibilityRole="header" style={{ ...theme.typography.heading, color: theme.color.text, flex: 1 }}>这是英文原文</Text>
              <IconTextAction icon="close-outline" iconOnly label="取消打开原文" onPress={onClose} />
            </View>
            <Text style={{ ...theme.typography.label, color: theme.color.primary }}>{source.label.replace(/^参考资料 · /u, "")}</Text>
            <Text style={body}>想看中文？可以用浏览器自带的网页翻译。</Text>
            <Text style={body}>在 iPhone 的 Safari 里，点地址栏左边的「页面菜单」按钮。</Text>
            <SafariMenuExample />
            <Text style={body}>在菜单里点「翻译成简体中文」。如果没看到这个选项，可以试试选中一段文字，再点「翻译」。</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: theme.space.sm }}>
              <Pressable
                accessibilityLabel="不再提示"
                accessibilityRole="checkbox"
                accessibilityState={{ checked: remember }}
                onPress={() => setRemember((value) => !value)}
                style={{ flexDirection: "row", alignItems: "center", minHeight: theme.size.minimumTouchTarget, gap: theme.space.sm }}
              >
                <View style={{
                  width: 20, height: 20, borderRadius: 4, borderWidth: 1, borderColor: theme.color.primary,
                  backgroundColor: remember ? theme.color.primary : "transparent", alignItems: "center", justifyContent: "center",
                }}>
                  {remember ? <Text allowFontScaling={false} style={{ color: theme.color.onPrimary }}>✓</Text> : null}
                </View>
                <Text style={body}>不再提示</Text>
              </Pressable>
              <View style={{ minWidth: 126, maxWidth: "100%" }}>
                <ReadingButton label="我知道了 ↗" accessibilityLabel="我知道了" onPress={() => onConfirm(remember)} />
              </View>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

function openInBrowser(source: EnglishSource) {
  void Linking.openURL(source.url).catch(() => {
    Alert.alert("暂时无法打开文章", "请检查网络连接后重试。");
  });
}

export function useEnglishSource() {
  const [pending, setPending] = useState<EnglishSource | null>(null);
  function openSource(source: EnglishSource) {
    if (shouldShowEnglishPrompt()) setPending(source);
    else openInBrowser(source);
  }
  const prompt = pending ? (
    <EnglishSourcePrompt
      source={pending}
      onClose={() => setPending(null)}
      onConfirm={(remember) => {
        acknowledgeEnglishPrompt(remember);
        setPending(null);
        openInBrowser(pending);
      }}
    />
  ) : null;
  return { openSource, prompt };
}
