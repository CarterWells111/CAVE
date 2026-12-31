import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, BackHandler, Image, Linking, Pressable, Text, useWindowDimensions, View } from "react-native";

import { useTheme } from "../../../core/design/theme-provider";
import { Button } from "../../../core/ui/Button";
import { InfoCard } from "../../../core/ui/info-card";
import { ProgressHeader } from "../../../core/ui/ProgressHeader";
import { contentHorizontalPadding, Screen } from "../../../core/ui/Screen";
import { PageHeader } from "../../../core/ui/page-header";
import { TextAction } from "../../../core/ui/text-action";
import type { SampleJourney } from "../catalog";
import type { PreferenceCardRepository } from "../preference-card";
import { JourneyKnowledgeCard } from "./journey-knowledge-card";
import { PreferenceCardEditor } from "./preference-card-editor";
import { useEnglishSource } from "./english-source-prompt";

function ReadingSources({ title, children }: { title: string; children: React.ReactNode }) {
  const theme = useTheme();
  const [expanded, setExpanded] = useState(false);
  return (
    <View style={{ borderTopColor: theme.color.borderSoft, borderTopWidth: theme.border.width }}>
      <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ expanded }}
        onPress={() => setExpanded(!expanded)}
        style={{ flexDirection: "row", alignItems: "center", minHeight: theme.size.minimumTouchTarget }}>
        <Text style={{ ...theme.typography.caption, color: theme.color.textSecondary, flex: 1 }}>{title}</Text>
        <Text style={{ ...theme.typography.cardTitle, color: theme.color.primary }}>{expanded ? "−" : "+"}</Text>
      </Pressable>
      {expanded ? children : null}
    </View>
  );
}

// Crop the existing expert-review-pending illustration in the UI, preserving its original asset.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const vulvaDiagram = require("../../../../../../assets/medical/vulva-anatomy-review-current.png");
const diagramAsset = Image.resolveAssetSource(vulvaDiagram);
const diagramSourceWidth = diagramAsset?.width || 1600;
const diagramSourceHeight = diagramAsset?.height || 900;
const diagramCrop = { left: 445, top: 85, width: 690, height: 800 } as const;
// The source image has flat margins; cover only the leader-line tails outside the number badges.
const diagramBackground = "#F1F1F0";
const diagramParts = [
  { number: 1, name: "阴阜", description: "外阴上方的隆起区域。", side: "right", x: 1085, y: 146 },
  { number: 2, name: "大阴唇", description: "外侧的两片皮肤褶皱，围在其他外阴结构外面。", side: "left", x: 480, y: 307 },
  { number: 3, name: "阴蒂", description: "在小阴唇上方相接的地方，可能看到阴蒂头。覆盖ta的皮肤叫阴蒂包皮，每个人露出的程度不同。阴蒂还有延伸到体内的部分。", side: "right", x: 1085, y: 317 },
  { number: 4, name: "小阴唇", description: "内侧的两片皮肤褶皱，围绕尿道口和阴道口。", side: "left", x: 480, y: 469 },
  { number: 5, name: "尿道口", description: "在阴蒂头下方、阴道口上方，尿液从这里排出。", side: "right", x: 1085, y: 415 },
  { number: 6, name: "阴道口", description: "在尿道口下方，通往体内的阴道。经血从这里流出。", side: "right", x: 1085, y: 528 },
  { number: 7, name: "肛门", description: "位于阴道口下方，是消化道末端的开口，不属于外阴。", side: "right", x: 1085, y: 776 },
] as const;
type DiagramPart = typeof diagramParts[number];

function DiagramGuide({ active, onSelect, diagramVisible }: { diagramVisible: boolean; active: DiagramPart | null; onSelect: (part: DiagramPart) => void }) {
  const theme = useTheme();
  return (
    <View style={{ gap: theme.space.sm }}>
      {diagramVisible ? (
        <Text style={{ ...theme.typography.body, color: theme.color.text }}>点图中的数字或下方名称，查看部位说明。</Text>
      ) : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.space.sm }}>
        {diagramParts.map((part) => {
          const selected = active === part;
          return (
            <Pressable key={part.number} accessibilityRole="button"
              accessibilityLabel={`查看 ${part.number} ${part.name}`} accessibilityState={{ selected }}
              onPress={() => onSelect(part)}
              style={{ backgroundColor: selected ? theme.color.primary : theme.color.surfaceAccent,
                borderRadius: theme.radius.control, justifyContent: "center",
                minHeight: theme.size.minimumTouchTarget, padding: theme.space.sm, maxWidth: "100%" }}>
              <Text style={{ ...theme.typography.label, color: selected ? theme.color.onPrimary : theme.color.text }}>
                {part.number} {part.name}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {active ? (
        <Text accessibilityLiveRegion="polite" selectable style={{ ...theme.typography.body, color: theme.color.text }}>
          {`${active.number} ${active.name}：${active.description}`}
        </Text>
      ) : null}
    </View>
  );
}

function DiagramButton({ label, onPress }: { label: string; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        alignItems: "center", backgroundColor: pressed ? "#542342" : "#6D345A",
        borderRadius: theme.radius.control, justifyContent: "center",
        minHeight: theme.size.primaryActionHeight, paddingHorizontal: theme.space.lg,
        paddingVertical: theme.space.compact, width: "100%",
      })}
    >
      <Text style={{ ...theme.typography.button, color: "#FFFFFF", textAlign: "center" }}>{label}</Text>
    </Pressable>
  );
}

function openArticle(url: string) {
  void Linking.openURL(url).catch(() => {
    Alert.alert("暂时无法打开文章", "请检查网络连接后重试。");
  });
}

type SampleJourneyScreenProps = {
  journey: SampleJourney;
  onExit: () => void;
  preferenceCards?: PreferenceCardRepository | undefined;
  preferenceCardOwner?: string | undefined;
  preferenceCardPersistence?: "memory-only" | "sqlcipher-secure-store" | undefined;
};

function SampleJourneyPages({ journey, onExit, preferenceCards, preferenceCardOwner, preferenceCardPersistence }: SampleJourneyScreenProps) {
  const theme = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const [pageIndex, setPageIndex] = useState(0);
  const { openSource, prompt } = useEnglishSource();
  const [diagramMode, setDiagramMode] = useState<"hidden" | "preview" | "revealed">("hidden");
  const revealed = diagramMode === "revealed";
  const [guidePart, setGuidePart] = useState<DiagramPart | null>(null);
  const [preferenceCardDirty, setPreferenceCardDirty] = useState(false);
  const [diagramLoadState, setDiagramLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [diagramLoadAttempt, setDiagramLoadAttempt] = useState(0);
  const page = journey.pages[pageIndex]!;
  const bodyJourney = journey.id === "journey-01";
  const contentWidth = Math.max(
    1,
    Math.min(windowWidth, theme.size.readableContentMax) - 2 * contentHorizontalPadding(windowWidth),
  );
  const diagramWidth = Math.min(contentWidth, 480);
  const diagramScale = diagramWidth / diagramCrop.width;
  const markerSize = 26;
  const isLastPage = pageIndex === journey.pages.length - 1;
  const confirmLeave = useCallback((proceed: () => void) => {
    if (!preferenceCardDirty) {
      proceed();
      return;
    }
    Alert.alert("偏好卡尚未保存", "离开后，当前修改会丢失。", [
      { text: "继续编辑", style: "cancel" },
      { text: "放弃修改", style: "destructive", onPress: () => {
        setPreferenceCardDirty(false);
        proceed();
      } },
    ]);
  }, [preferenceCardDirty]);
  const goBack = useCallback(() => {
    confirmLeave(() => {
      if (pageIndex === 0) onExit();
      else setPageIndex((current) => Math.max(0, current - 1));
    });
  }, [confirmLeave, onExit, pageIndex]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      goBack();
      return true;
    });
    return () => subscription.remove();
  }, [goBack]);

  useEffect(() => {
    if (!journey.pages.some((candidate) => candidate.showVulvaDiagram)) return;
    const uri = Image.resolveAssetSource(vulvaDiagram)?.uri;
    if (uri) void Image.prefetch(uri).catch(() => undefined);
  }, [journey]);

  return (
    <Screen
      compactFixedHeader
      contentContainerStyle={{ paddingTop: theme.space.xs }}
      fixedHeader={(
        <ProgressHeader
          compact
          currentPage={pageIndex + 1}
          onExit={() => confirmLeave(onExit)}
          showProgress
          totalPages={journey.pages.length}
          {...(pageIndex > 0 ? { onBack: goBack } : {})}
        />
      )}
      scrollResetKey={pageIndex}
      testID="sample-journey-scroll"
    >
      <View style={{ flexGrow: 1, gap: theme.space.compact, minWidth: 0 }}>
        <View style={{ alignItems: "baseline", columnGap: theme.space.sm, flexDirection: "row", flexWrap: "wrap", rowGap: theme.space.xs }}>
          <Text selectable style={{ ...theme.typography.caption, color: theme.color.textSecondary }}>
            {journey.title}
          </Text>
          <Text selectable style={{ ...theme.typography.label, color: theme.color.primary }}>
            {journey.statusLabel ?? (journey.preview ? "样板 · 框架预览" : "身体知识 · 待专业复核")}
          </Text>
        </View>
        <View style={{ gap: bodyJourney ? theme.space.compact : theme.space.md }}>
          {bodyJourney ? (
            <Text accessibilityRole="header" selectable style={{ ...theme.typography.title, fontSize: 23, lineHeight: 32, color: theme.color.text }}>
              {page.title}
            </Text>
          ) : <PageHeader title={page.title} />}
          <Text selectable style={{ ...theme.typography.body, color: theme.color.text, flexShrink: 1 }}>
            {page.body}
          </Text>
          {page.careNote ? (
            <>
              <Text selectable style={{ ...theme.typography.body, fontWeight: "600", color: theme.color.primary }}>{page.prompt}</Text>
              <View style={{ backgroundColor: theme.color.surfaceAccent, borderRadius: theme.radius.control, padding: theme.space.compact, gap: theme.space.xs }}>
                <Text accessibilityRole="header" style={{ ...theme.typography.cardTitle, fontWeight: "600", color: theme.color.text }}>
                  {page.careNote.title}
                </Text>
                <Text selectable style={{ ...theme.typography.body, color: theme.color.text }}>{page.careNote.body}</Text>
              </View>
            </>
          ) : null}
          {page.cards ? (
            <View style={{ gap: theme.space.sm }}>
              {page.cards.map((card) => <JourneyKnowledgeCard card={card} key={card.title} onOpenSource={openArticle} />)}
            </View>
          ) : null}
          {page.footer && page.careNote ? (
            <Text selectable style={{ ...theme.typography.body, color: theme.color.text }}>{page.footer}</Text>
          ) : page.footer ? (
            <View style={{
              backgroundColor: theme.color.surfaceAccent,
              borderColor: theme.color.borderSoft,
              borderRadius: theme.radius.control,
              borderWidth: theme.border.width,
              padding: theme.space.md,
            }}>
              <Text selectable style={{ ...theme.typography.body, color: theme.color.text }}>
                {page.footer}
              </Text>
            </View>
          ) : null}
          {page.preferenceCard ? preferenceCards && preferenceCardOwner ? (
            <PreferenceCardEditor
              ownerId={preferenceCardOwner}
              onDirtyChange={setPreferenceCardDirty}
              persistence={preferenceCardPersistence ?? "memory-only"}
              repository={preferenceCards}
            />
          ) : (
            <Text accessibilityRole="alert" style={{ ...theme.typography.body, color: theme.color.textSecondary }}>
              暂时无法读取偏好卡，请重新进入旅程后重试。
            </Text>
          ) : null}
          {page.showVulvaDiagram ? (
            <View style={{ alignSelf: "center", gap: theme.space.md, maxWidth: 480, width: "100%" }}>
              {!revealed ? (
                <Text style={{ ...theme.typography.body, color: theme.color.text }}>
                  {diagramMode === "hidden" ? "下面是一张外阴结构示意图。\n" : ""}
                  不想看图，也可以直接点下方的部位名称。
                </Text>
              ) : null}
              {diagramMode !== "hidden" ? (
                <View style={{ gap: theme.space.md }}>
                  {diagramLoadState === "error" ? (
                    <View style={{ gap: theme.space.md }}>
                      <Text accessibilityRole="alert" style={{ ...theme.typography.body, color: theme.color.text }}>
                        图片加载失败，请重试。
                      </Text>
                      <DiagramButton label="重试加载图片" onPress={() => {
                        setDiagramLoadState("loading");
                        setDiagramLoadAttempt((attempt) => attempt + 1);
                      }} />
                    </View>
                  ) : (
                    <View
                      style={{ alignSelf: "center", backgroundColor: theme.color.surface, height: diagramCrop.height * diagramScale, overflow: "hidden", width: diagramWidth }}
                      testID="journey-01-diagram-viewport"
                    >
                      <Image
                        blurRadius={revealed ? 0 : 24}
                        accessibilityLabel={revealed ? "外阴结构示意图，数字 1 至 7 的部位说明列于图下" : "外阴结构图，模糊预览"}
                        accessibilityRole="image"
                        key={diagramLoadAttempt}
                        onError={() => setDiagramLoadState("error")}
                        onLoad={() => setDiagramLoadState("ready")}
                        source={vulvaDiagram}
                        style={{
                          height: diagramSourceHeight * diagramScale,
                          left: -diagramCrop.left * diagramScale,
                          opacity: diagramLoadState === "ready" ? 1 : 0,
                          position: "absolute",
                          top: -diagramCrop.top * diagramScale,
                          width: diagramSourceWidth * diagramScale,
                        }}
                        testID="journey-01-diagram"
                      />
                      {diagramLoadState === "loading" ? (
                        <View style={{ alignItems: "center", bottom: 0, gap: theme.space.sm, justifyContent: "center", left: 0, position: "absolute", right: 0, top: 0 }}>
                          <ActivityIndicator color={theme.color.primary} />
                          <Text accessibilityLiveRegion="polite" style={{ ...theme.typography.body, color: theme.color.textSecondary }}>
                            结构图正在加载…
                          </Text>
                        </View>
                      ) : null}
                      {diagramLoadState === "ready" && !revealed ? (
                        <View style={{
                          position: "absolute", top: 0, bottom: 0, left: 0, right: 0,
                          backgroundColor: theme.color.background + "DA", justifyContent: "center",
                          alignItems: "center", gap: theme.space.sm, paddingHorizontal: theme.space.lg,
                        }}>
                          <Text style={{ ...theme.typography.body, textAlign: "center", color: theme.color.text }}>
                            确认后将显示清晰的外阴结构图
                          </Text>
                          <DiagramButton label="确认查看" onPress={() => setDiagramMode("revealed")} />
                        </View>
                      ) : null}
                      {diagramLoadState === "ready" && revealed ? diagramParts.map((part) => {
                        const markerCenter = (part.x - diagramCrop.left) * diagramScale;
                        const maskLeft = part.side === "left" ? 0 : markerCenter + markerSize / 2;
                        const maskWidth = part.side === "left" ? markerCenter - markerSize / 2 : diagramWidth - maskLeft;
                        return (
                          <View
                            accessible={false}
                            key={`line-tail-${part.number}`}
                            style={{
                              backgroundColor: diagramBackground, height: 8, left: maskLeft,
                              position: "absolute", top: (part.y - diagramCrop.top) * diagramScale - 4,
                              width: Math.max(0, maskWidth),
                            }}
                            testID={`journey-01-line-tail-${part.number}`}
                          />
                        );
                      }) : null}
                      {diagramLoadState === "ready" && revealed ? diagramParts.map((part) => (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`图中 ${part.number} ${part.name}`}
                          accessibilityState={{ selected: guidePart === part }}
                          hitSlop={10}
                          onPress={() => setGuidePart(part)}
                          key={part.number}
                          style={{
                            alignItems: "center", backgroundColor: theme.color.primary, borderRadius: markerSize / 2,
                            ...(guidePart === part ? {
                              backgroundColor: theme.color.primaryPressed, borderColor: theme.color.onPrimary, borderWidth: 2,
                              transform: [{ scale: 1.2 }],
                            } : {}),
                            height: markerSize, justifyContent: "center",
                            left: (part.x - diagramCrop.left) * diagramScale - markerSize / 2,
                            position: "absolute",
                            top: (part.y - diagramCrop.top) * diagramScale - markerSize / 2,
                            width: markerSize,
                          }}
                        >
                          <Text allowFontScaling={false} style={{ color: theme.color.onPrimary, fontSize: 14, fontWeight: "700" }}>
                            {part.number}
                          </Text>
                        </Pressable>
                      )) : null}
                    </View>
                  )}
                  <DiagramButton label="隐藏图片" onPress={() => setDiagramMode("hidden")} />
                </View>
              ) : (
                <View style={{ gap: theme.space.sm }}>
                  <DiagramButton label="查看外阴结构图" onPress={() => {
                    setDiagramLoadState("loading");
                    setGuidePart(null);
                    setDiagramMode("preview");
                  }} />
                </View>
              )}
              <DiagramGuide diagramVisible={revealed} active={guidePart} onSelect={setGuidePart} />
            </View>
          ) : null}
          {page.sources ? (
            <ReadingSources key={pageIndex} title="参考资料">
              {page.sources.map(source => (
                <TextAction key={source.url} label={source.label} onPress={() => openSource(source)} underlined />
              ))}
            </ReadingSources>
          ) : null}
          {prompt}
          {page.article ? (
            <InfoCard title={page.article.title} variant="medical">
              <Text selectable style={{ ...theme.typography.body, color: theme.color.text }}>
                {page.article.summary}
              </Text>
              <TextAction
                label={`阅读中文简述：${page.article.title}\n参考自${page.article.organization}的患者资料`}
                onPress={() => openArticle(page.article!.url)}
                underlined
              />
            </InfoCard>
          ) : null}
          {page.webLink ? (
            <TextAction
              label={page.webLink.label}
              onPress={() => openArticle(page.webLink!.url)}
              underlined
            />
          ) : null}
        </View>
        <View style={{ flexGrow: 1 }} />
        <Button
          label={isLastPage ? "返回地图" : "下一页"}
          onPress={isLastPage ? () => confirmLeave(onExit) : () => {
            setDiagramMode("hidden");
            setPageIndex((current) => Math.min(journey.pages.length - 1, current + 1));
          }}
        />
      </View>
    </Screen>
  );
}

export function SampleJourneyScreen(props: SampleJourneyScreenProps) {
  // This key intentionally makes every different sample a fresh, local-only preview.
  return <SampleJourneyPages key={props.journey.id} {...props} />;
}
