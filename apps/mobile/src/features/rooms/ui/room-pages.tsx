import * as Clipboard from "expo-clipboard";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Alert, Pressable, Text, TextInput, View } from "react-native";

import { useTheme } from "../../../core/design/theme-provider";
import { Button } from "../../../core/ui/Button";
import { LoadingStatus } from "../../../core/ui/LoadingStatus";
import { Screen } from "../../../core/ui/Screen";
import { ActionRow } from "../../../core/ui/action-row";
import { BottomSheet } from "../../../core/ui/bottom-sheet";
import { HelpText, PageHeader } from "../../../core/ui/page-header";
import { TextAction } from "../../../core/ui/text-action";
import { backOrHome } from "../../shell/ui/safe-navigation";
import { ROOM_QUESTIONS, ROOM_SCENARIOS, ROOM_QUESTION_IDS, mayGenerateReport, normalizeInviteToken, type Room, type RoomApi, type RoomQuestionId, type RoomReport } from "../domain/room";
import { ROOM_ANSWER_GUIDES } from "../domain/room-answer-guides";
import type { CaveActions, ReadyReport } from "../../cave-bridge";
import { REPORT_ROLE_NOTE, visibleReportForDiscussion } from "../domain/report-text";
import { RoomApiError } from "../infrastructure/room-api-client";

function Feedback({ message }: { message: string | null }) {
  const theme = useTheme();
  return message ? <Text accessibilityRole="alert" selectable style={{ ...theme.typography.body, color: theme.color.text }}>{message}</Text> : null;
}

function RoomHeader({ title, help }: { title: string; help: ReactNode }) {
  const router = useRouter();
  return <PageHeader title={title} help={help} onBack={() => router.canGoBack() ? router.back() : router.replace("/(tabs)/rooms")} />;
}

function useOperation() {
  const [busy, setBusy] = useState(false);
  const [questionId, setQuestionId] = useState<RoomQuestionId | undefined>();
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const focus = useRef(0);
  useFocusEffect(useCallback(() => () => { focus.current += 1; }, []));
  const run = async (action: (isCurrent: () => boolean) => Promise<void>, question?: RoomQuestionId) => {
    if (inFlight.current) return;
    const started = focus.current;
    setQuestionId(question);
    inFlight.current = true; setBusy(true); setError(null);
    try { await action(() => started === focus.current); }
    catch (error) {
      setError(error instanceof RoomApiError && error.code === "HTTP_404"
        ? "双人房间内测尚未开启，请稍后再试。"
        : "操作失败，请检查网络后重试。");
    }
    finally { inFlight.current = false; setBusy(false); }
  };
  return { busy, error, run, setError, questionId };
}

// A late focus refresh must not overwrite a newer read or a saved answer.
function useRoomRead<T>(read: () => Promise<T>, reconcile?: (previous: T | null, incoming: T, fromRead: boolean) => T) {
  const generation = useRef(0);
  const [state, setState] = useState<{ data: T | null; error: unknown; loading: boolean }>({
    data: null, error: null, loading: true,
  });
  const update = useCallback((data: T, fromRead = false) => {
    generation.current += 1;
    setState(previous => ({ data: reconcile ? reconcile(previous.data, data, fromRead) : data, error: null, loading: false }));
  }, [reconcile]);
  const load = useCallback(async () => {
    const request = ++generation.current;
    setState(previous => previous.loading ? previous : { ...previous, loading: true, error: null });
    try {
      const data = await read();
      if (generation.current === request) update(data, true);
    } catch (error) {
      if (generation.current === request) setState(previous => ({ ...previous, error: error ?? true, loading: false }));
    }
  }, [read, update]);
  useFocusEffect(useCallback(() => {
    void load();
    return () => { generation.current += 1; };
  }, [load]));
  return { ...state, load, update };
}

const overnight = ROOM_SCENARIOS.find(item => item.id === "first-overnight")!;

export function RoomListPage() {
  const router = useRouter();
  const theme = useTheme();
  return <Screen contentSafeAreaTop>
    <View style={{ gap: theme.space.md }}>
      <PageHeader title="双人空间" onBack={() => backOrHome(router)} help={<HelpText>从一个情景开始。双人模式中，你们分别作答；原文只给本人查看，共同报告在两人完成并同意后才可生成。</HelpText>} />
      <ActionRow title={overnight.title} subtitle={overnight.introduction} onPress={() => router.push({ pathname: "/rooms/choose", params: { scenario: overnight.id } })} />
      <Text accessibilityRole="header" style={{ ...theme.typography.cardTitle, color: theme.color.text }}>房间工具</Text>
      <View testID="room-primary-actions" style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.space.sm }}>
        <TextAction label="加入房间" onPress={() => router.push("/join")} />
        <TextAction label="我的房间" onPress={() => router.push("/rooms/mine")} />
      </View>
    </View>
  </Screen>;
}

export function MyRoomsPage({ api }: { api: RoomApi }) {
  const router = useRouter();
  const theme = useTheme();
  const { data, loading, error: cause, load } = useRoomRead(useCallback(() => api.list(), [api]));
  const rooms = data ?? [];
  const error = cause === null ? null : cause instanceof RoomApiError && cause.status === 404
    ? "双人房间内测尚未开启。你可以先查看情景，选择单人模式体验。"
    : "房间状态暂时无法读取，请重试。";
  return <Screen contentSafeAreaTop>
    <View style={{ gap: theme.space.md }}>
      <RoomHeader title="我的房间" help={<HelpText>这里只显示当前仍可打开的房间。打开可继续作答、等待对方或查看共同报告，刷新可读取最新状态。自己的房间活动与已保存回答会留在本机历史中，终止房间不会自动清除这些本机历史。</HelpText>} />
      <Button label="新建房间" onPress={() => router.push("/rooms/new")} />
      {loading && data === null ? <LoadingStatus message="正在读取房间…" /> : null}
      <Feedback message={error} />
      <Feedback message={api.historyWarning ?? null} />
      {!loading && !error && rooms.length === 0 ? <Text selectable style={{ ...theme.typography.body, color: theme.color.textSecondary }}>还没有房间。可以新建一个，先独立作答，再邀请伴侣加入。</Text> : null}
      {rooms.map((room) => <ActionRow key={room.id} title={ROOM_SCENARIOS.find((scenario) => scenario.id === room.scenarioId)?.title ?? "房间"} subtitle={room.status === "ended" ? "已终止" : room.status === "reported" ? "查看报告" : room.status === "ready" ? "待生成报告" : room.participantCount < 2 ? "待加入" : room.myCompleted ? "等待对方完成" : "继续作答"} onPress={() => router.push({ pathname: "/rooms/[roomId]", params: { roomId: room.id } })} />)}
      <Text accessibilityRole="header" style={{ ...theme.typography.cardTitle, color: theme.color.text }}>房间工具</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.space.sm }}>
        <TextAction label="加入房间" onPress={() => router.push("/join")} />
        <TextAction label="刷新房间状态" loading={loading} onPress={() => { void load(); }} />
      </View>
    </View>
  </Screen>;
}

export function RoomNewPage({ api }: { api: RoomApi }) {
  const router = useRouter();
  const theme = useTheme();
  const operation = useOperation();
  return <Screen contentSafeAreaTop>
    <View style={{ gap: theme.space.md }}>
      <RoomHeader title="新建房间" help={<HelpText>创建后可先独立作答，再邀请伴侣。</HelpText>} />
      <Text accessibilityRole="header" style={{ ...theme.typography.cardTitle, color: theme.color.text }}>{overnight.title}</Text>
      <Text selectable style={{ ...theme.typography.body, color: theme.color.textSecondary }}>{overnight.introduction}</Text>
      <Text selectable style={{ ...theme.typography.body, color: theme.color.textSecondary }}>你的回答会逐题加密保存到云端，原文仅你能查看；双方完成并分别同意后，才能生成共同报告。不要填写不希望上传的内容。</Text>
      <Button label="同意云端保存，创建房间" loading={operation.busy} onPress={() => { void operation.run(async isCurrent => {
        const room = await api.create(overnight.id);
        if (!isCurrent()) return;
        router.replace({ pathname: "/rooms/[roomId]", params: { roomId: room.id } });
      }); }} />
      <Feedback message={operation.error} />
    </View>
  </Screen>;
}

export function RoomChoicePage({ scenarioId, onSingle, onDuo }: { scenarioId: "first-overnight"; onSingle(): void | Promise<void>; onDuo(): void }) {
  const theme = useTheme();
  const operation = useOperation();
  const scenario = ROOM_SCENARIOS.find((item) => item.id === scenarioId)!;
  return <Screen contentSafeAreaTop>
    <View style={{ gap: theme.space.md }}>
      <RoomHeader title={scenario.title} help={<HelpText>{scenario.introduction} 可以独立探索，也可以邀请伴侣分别作答。</HelpText>} />
      <Text accessibilityRole="header" style={{ ...theme.typography.cardTitle, color: theme.color.text }}>单人探索</Text>
      <Text selectable style={{ ...theme.typography.body, color: theme.color.textSecondary }}>先从自己的感受与边界开始。</Text>
      <Button label="一个人探索" loading={operation.busy} onPress={() => { void operation.run(async () => { await onSingle(); }); }} />
      <Text accessibilityRole="header" style={{ ...theme.typography.cardTitle, color: theme.color.text }}>双人探索</Text>
      <Text selectable style={{ ...theme.typography.body, color: theme.color.textSecondary }}>双人模式会创建云端房间。你的回答会逐题保存到云端，仅你能查看原文；两人完成并明确同意后，可生成双方可见的共同报告。不要在答案中填写不希望上传的内容。</Text>
      <TextAction disabled={operation.busy} label="双人一起探索" onPress={onDuo} />
      <Feedback message={operation.error} />
    </View>
  </Screen>;
}

export function RoomStartPage({ api, scenarioId }: { api: RoomApi; scenarioId: "first-overnight" }) {
  const router = useRouter();
  const theme = useTheme();
  const operation = useOperation();
  const scenario = ROOM_SCENARIOS.find((item) => item.id === scenarioId)!;
  return <Screen contentSafeAreaTop><View style={{ gap: theme.space.md }}>
    <RoomHeader title={`${scenario.title} · 双人房间`} help={<HelpText>创建后可以先独立作答，再邀请对方。</HelpText>} />
    <Text selectable style={{ ...theme.typography.body, color: theme.color.textSecondary }}>{scenario.introduction}</Text>
    <Text selectable style={{ ...theme.typography.body, color: theme.color.textSecondary }}>你的回答逐题上传并保存在云端，原文只给你查看。完成时还需另行同意生成双方可见的共同报告。</Text>
    <Button label="同意云端保存，创建房间" loading={operation.busy} onPress={() => { void operation.run(async isCurrent => {
      const room = await api.create(scenarioId);
      if (!isCurrent()) return;
      router.replace({ pathname: "/rooms/[roomId]", params: { roomId: room.id } });
    }); }} />
    <Feedback message={operation.error} />
  </View></Screen>;
}

export function RoomJoinPage({ api, initialToken }: { api: RoomApi; initialToken?: string }) {
  const router = useRouter();
  const theme = useTheme();
  const [token, setToken] = useState(initialToken ?? "");
  const operation = useOperation();
  useEffect(() => { if (initialToken) setToken(initialToken); }, [initialToken]);
  const normalized = normalizeInviteToken(token);
  return <Screen contentSafeAreaTop>
    <View style={{ gap: theme.space.md }}>
      <RoomHeader title="加入双人房间" help={<HelpText>请用自己的账号加入，输入对方发来的邀请令牌。</HelpText>} />
      <Text style={{ ...theme.typography.cardTitle, color: theme.color.text }}>邀请令牌</Text>
      <TextInput accessibilityLabel="邀请令牌" autoCapitalize="none" autoCorrect={false} maxLength={256} onChangeText={setToken} placeholder="输入邀请令牌" placeholderTextColor={theme.color.textSecondary} style={{ ...theme.typography.body, backgroundColor: theme.color.surface, borderColor: theme.color.border, borderWidth: theme.border.width, borderRadius: theme.radius.control, color: theme.color.text, padding: theme.space.md }} value={token} />
      <Text selectable style={{ ...theme.typography.body, color: theme.color.textSecondary }}>加入后，你的回答会逐题保存到云端，原文只给你查看。共同报告需要双方完成并同意。</Text>
      <Button disabled={normalized === null} label="同意云端保存，加入房间" loading={operation.busy} onPress={() => { if (normalized) void operation.run(async isCurrent => {
        const room = await api.join(normalized);
        if (!isCurrent()) return;
        router.replace({ pathname: "/rooms/[roomId]", params: { roomId: room.id } });
      }); }} />
      <Feedback message={operation.error} />
    </View>
  </Screen>;
}

function Question({ api, question, room, operation, onUpdate }: {
  api: RoomApi;
  question: { id: RoomQuestionId; title: string; prompt: string };
  room: Room;
  operation: ReturnType<typeof useOperation>;
  onUpdate(room: Room): void;
}) {
  const theme = useTheme();
  const saved = room.myAnswers[question.id] ?? "";
  const [edit, setEdit] = useState<{ text: string } | null>(null);
  const draft = edit?.text ?? saved;
  const [guideIndex, setGuideIndex] = useState(0);
  const guides = ROOM_ANSWER_GUIDES[room.scenarioId][question.id];
  const saving = operation.busy && operation.questionId === question.id;
  const canEdit = !room.myCompleted || room.report?.status === "insufficient";
  const save = () => {
    void operation.run(async () => {
      const result = await api.saveAnswer(room.id, question.id, draft.trim());
      onUpdate(result);
      // Keep any later edit, even if it restores the old text or clears the field.
      setEdit(current => current === edit ? null : current);
    }, question.id);
  };
  return <View testID={`room-question-${question.id}`} style={{ gap: theme.space.compact, padding: theme.space.md, backgroundColor: theme.color.surface, borderWidth: theme.border.width, borderColor: theme.color.borderSoft, borderCurve: "continuous", borderRadius: theme.radius.feature }}>
    <Text selectable style={{ ...theme.typography.cardTitle, color: theme.color.text }}>{question.title}</Text>
    <Text selectable style={{ ...theme.typography.body, color: theme.color.textSecondary }}>{question.prompt}</Text>
    <TextInput accessibilityLabel={`${question.title}的回答`} editable={canEdit && room.status !== "ended"} maxLength={2000} multiline onChangeText={text => setEdit({ text })} placeholder="写下你的想法" placeholderTextColor={theme.color.textSecondary} style={{ ...theme.typography.body, backgroundColor: theme.color.canvasSoft, borderColor: theme.color.border, borderWidth: theme.border.width, borderRadius: theme.radius.control, color: theme.color.text, minHeight: 100, padding: theme.space.md, textAlignVertical: "top" }} value={draft} />
    {canEdit && room.status !== "ended" ? <View style={{ gap: theme.space.xs }}>
      <Text selectable style={{ ...theme.typography.body, color: theme.color.textSecondary }}>示例回答：{guides[guideIndex]}</Text>
      <TextAction label="下一个引导" accessibilityLabel={question.title + "：下一个引导"} onPress={() => setGuideIndex((current) => (current + 1) % guides.length)} />
    </View> : null}
    {canEdit && room.status !== "ended" && (draft.trim() || saved.trim() || saving) ?
      <TextAction disabled={operation.busy || draft === saved} label="保存这题到云端" loading={saving} onPress={save} /> : null}
    {operation.questionId === question.id ? <Feedback message={operation.error} /> : null}
  </View>;
}

function ReportContent({ report }: { report: RoomReport }) {
  const theme = useTheme();
  const section = (title: string, body: string) => <View style={{ gap: theme.space.xs }}>
    <Text selectable style={{ ...theme.typography.cardTitle, color: theme.color.text }}>{title}</Text>
    <Text selectable style={{ ...theme.typography.body, color: theme.color.text }}>{body}</Text>
  </View>;
  return <View style={{ gap: theme.space.md }}>
    <Text accessibilityRole="header" selectable style={{ ...theme.typography.title, color: theme.color.text }}>共同报告</Text>
    {report.status === "ready" ? <>
      <Text selectable style={{ ...theme.typography.body, color: theme.color.textSecondary }}>{REPORT_ROLE_NOTE}</Text>
      {section("共同点与差异", report.sections.commonAndDifferences)}
      {section("给你们的建议", report.sections.adviceForBoth)}
      {section("接下来的建议", report.sections.nextSteps)}
    </> : <Text selectable style={{ ...theme.typography.body, color: theme.color.text }}>{report.message}</Text>}
  </View>;
}

type RoomDetailProps = {
  api: RoomApi;
  roomId: string;
  onExport?: (view: View) => Promise<void>;
  onDiscuss?: CaveActions["discussReport"] | undefined;
};

function ReportDiscussion({ report, scenarioId, onDiscuss }: {
  report: ReadyReport;
  scenarioId: Room["scenarioId"];
  onDiscuss: RoomDetailProps["onDiscuss"];
}) {
  const lastPress = useRef<number | null>(null);
  const [error, setError] = useState(false);
  const discuss = () => {
    if (!onDiscuss) return;
    // The bridge opens the overlay synchronously. Ignore a double tap during its transition.
    const now = Date.now();
    if (lastPress.current !== null && now - lastPress.current < 800) return;
    lastPress.current = now;
    setError(false);
    try {
      onDiscuss(visibleReportForDiscussion(report, scenarioId));
    } catch {
      lastPress.current = null;
      setError(true);
    }
  };
  return <>
    <HelpText>点击后，私人 AI 会分析这份共同报告并向你提问，使用 1 次对话额度。不会带入你们的原始回答，对方也看不到你的聊天和记忆。</HelpText>
    <Button label="聊一聊" disabled={!onDiscuss} onPress={discuss} />
    {error ? <Feedback message="暂时无法打开私人 AI，请稍后重试。" /> : null}
  </>;
}

export function RoomDetailPage(props: RoomDetailProps) {
  return <RoomDetailContent key={props.roomId} {...props} />;
}

type RoomSnapshot = Room | "unavailable";

// A local end returns an ended snapshot. A remote end or expiry removes the room.
async function readRoom(api: RoomApi, roomId: string): Promise<RoomSnapshot> {
  try {
    return await api.get(roomId);
  } catch (error) {
    if (error instanceof RoomApiError && error.code === "ROOM_NOT_FOUND" && error.status === 404) return "unavailable";
    throw error;
  }
}

function reconcileRoom(previous: RoomSnapshot | null, incoming: RoomSnapshot, fromRead: boolean) {
  // Only a fresh read may restore access after ROOM_NOT_FOUND, never a pending write.
  if (previous === "unavailable") return fromRead ? incoming : previous;
  if (previous?.status === "ended") return previous;
  return incoming;
}

function RoomDetailContent({ api, roomId, onExport, onDiscuss }: RoomDetailProps) {
  const theme = useTheme();
  const { data, loading, error, load, update: setRoom } = useRoomRead(
    useCallback(() => readRoom(api, roomId), [api, roomId]), reconcileRoom,
  );
  const room = data === "unavailable" ? null : data;
  const [reportConsent, setReportConsent] = useState(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const [inviteMessage, setInviteMessage] = useState<string | null>(null);
  const [reportToolsOpen, setReportToolsOpen] = useState(false);
  const [answersOpen, setAnswersOpen] = useState(false);
  const reportView = useRef<View>(null);
  const reportToolsTrigger = useRef<View>(null);
  // Every answer and completion returns a whole room snapshot. Share the write guard.
  const operation = useOperation();
  const savingAnswer = operation.busy && operation.questionId !== undefined;
  const scenario = ROOM_SCENARIOS.find((item) => item.id === room?.scenarioId);
  const report = room?.id === roomId && room.status === "reported" && room.myCompleted && room.partnerCompleted && room.reportConsent
    ? room.report : undefined;
  return <Screen contentSafeAreaTop>
    <View style={{ gap: theme.space.md }}>
      <RoomHeader title={scenario?.title ?? "双人房间"} help={<>
        <HelpText>你们分别作答，原文只给本人查看。每题可跳过，双方完成并分别同意后才可生成共同报告。</HelpText>
        <HelpText>房间工具可刷新状态、邀请对方或终止房间。你可以在报告下方导出图片，也可以点「聊一聊」把共同报告带入私人 AI。</HelpText>
        <HelpText>自己的操作、已保存回答及获授权可见的报告会保留在本机房间历史中。终止房间不会清除历史，清除本机数据或删除账号会清除这些历史。</HelpText>
      </>} />
      <Feedback message={error === null ? null : "房间暂时无法读取，请重试。"} />
      {data === "unavailable" ? <Feedback message="房间已终止或不可用，不能继续作答或生成报告。" /> : null}
      <Feedback message={api.historyWarning ?? null} />
      {data === null && loading ? <LoadingStatus message="正在读取房间…" /> : null}
      {!room && (data !== null || !loading) ? <TextAction label="刷新状态" loading={loading} onPress={() => { void load(); }} /> : null}
      {room ? <>
        <Text selectable style={{ ...theme.typography.body, color: theme.color.textSecondary }}>我的进度：{room.myCompleted ? "已完成" : `${ROOM_QUESTION_IDS.filter((id) => room.myAnswers[id]?.trim()).length}/4 题已保存`} · 对方：{room.participantCount < 2 ? "未加入" : room.partnerCompleted ? "已完成" : "进行中"}</Text>
        {room.status === "ended" ? <Text selectable style={{ ...theme.typography.body, color: theme.color.textSecondary }}>房间已终止，不能继续作答或生成报告。</Text> : <>
          <Text accessibilityRole="header" style={{ ...theme.typography.cardTitle, color: theme.color.text }}>下一步</Text>
          <Text selectable style={{ ...theme.typography.body, color: theme.color.textSecondary }}>{
            report?.status === "ready" ? "共同报告已生成，可以阅读下方报告。"
              : report?.status === "insufficient" ? "信息不足时可以补充自己的回答；保存后需再次确认生成共同报告。"
                : report?.status === "paused" ? "请先阅读下方报告中的暂停提示。"
                  : !room.myCompleted ? "逐题保存你的回答，再确认是否生成共同报告。"
                    : mayGenerateReport(room) ? "双方已完成并同意，可以生成共同报告。"
                      : "你的回答已完成。等待对方完成后刷新状态。"
          }</Text>
          {room.myCompleted && !room.report && !mayGenerateReport(room) ? <Button label="刷新状态" loading={loading} onPress={() => { void load(); }} /> : null}
          {mayGenerateReport(room) ? <Button label="生成共同报告" disabled={savingAnswer} loading={operation.busy && !savingAnswer} onPress={() => { void operation.run(async () => setRoom(await api.generateReport(room.id))); }} /> : null}
          {report ? <>
            <View collapsable={false} ref={reportView} style={{ backgroundColor: theme.color.surface, gap: theme.space.md, padding: theme.space.lg }}>
              <ReportContent report={report} />
            </View>
            {report.status === "ready" ? <>
              <ReportDiscussion report={report} scenarioId={room.scenarioId} onDiscuss={loading || error || operation.busy ? undefined : onDiscuss} />
              <TextAction ref={reportToolsTrigger} label="报告工具" onPress={() => setReportToolsOpen(true)} />
              <BottomSheet title="报告工具" visible={reportToolsOpen} onClose={() => setReportToolsOpen(false)} returnFocusRef={reportToolsTrigger}>
                {onExport ? <>
                  <HelpText>导出图片仅保存到本机相册。相册权限、系统云照片或设备备份可能同步这张图片；房间不会自动替你备份导出文件。</HelpText>
                  <TextAction label="导出报告（图片）" onPress={() => { const view = reportView.current; if (!view) return; setExportMessage(null); void onExport(view).then(() => setExportMessage("已保存到本机相册。"), () => setExportMessage("保存失败，请检查相册权限后重试。")); }} />
                  <Feedback message={exportMessage} />
                </> : null}
                <Feedback message={operation.error} />
              </BottomSheet>
            </> : null}
          </> : null}
          {room.myCompleted && room.report?.status !== "insufficient" ? <TextAction label={answersOpen ? "收起我的回答" : "查看我的回答"} onPress={() => setAnswersOpen((value) => !value)} /> : null}
          {!room.myCompleted || room.report?.status === "insufficient" || answersOpen ? <>
            <Text accessibilityRole="header" style={{ ...theme.typography.cardTitle, color: theme.color.text }}>我的回答</Text>
            <Text selectable style={{ ...theme.typography.body, color: theme.color.textSecondary }}>每题需点击保存才会上传到云端，原文只给你查看。不要填写不希望上传的内容。</Text>
            {ROOM_QUESTIONS[room.scenarioId].map((question) => <Question api={api} key={`${room.id}:${room.scenarioId}:${question.id}`} operation={operation} onUpdate={setRoom} question={question} room={room} />)}
          </> : null}
          {!room.myCompleted ? <>
            <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: reportConsent }} onPress={() => setReportConsent((value) => !value)} style={{ flexDirection: "row", gap: theme.space.sm, paddingVertical: theme.space.sm }}>
              <Text style={{ color: theme.color.text }}>{reportConsent ? "☑" : "☐"}</Text>
              <Text selectable style={{ ...theme.typography.body, color: theme.color.text, flex: 1 }}>我同意在双方完成后，从各自已上传的回答生成双方可见的共同报告；我的原文仍只给我查看。</Text>
            </Pressable>
            <Button disabled={!reportConsent || savingAnswer} label="完成我的回答" loading={operation.busy && !savingAnswer} onPress={() => { void operation.run(async () => setRoom(await api.complete(room.id, true))); }} />
          </> : null}
        </>}
        <Text accessibilityRole="header" style={{ ...theme.typography.cardTitle, color: theme.color.text }}>房间工具</Text>
        {!(room.myCompleted && !room.report && !mayGenerateReport(room) && room.status !== "ended") ? <TextAction label="刷新状态" loading={loading} onPress={() => { void load(); }} /> : null}
        {room.participantCount < 2 && room.status !== "ended" ? <>
          <Text selectable style={{ ...theme.typography.body, color: theme.color.textSecondary }}>每次复制都会签发新邀请，并使之前的链接失效。</Text>
          <TextAction label="签发并复制加入链接" disabled={savingAnswer} loading={operation.busy && !savingAnswer} onPress={() => { void operation.run(async isCurrent => {
            const token = await api.issueInvite(room.id);
            if (!isCurrent()) return;
            await Clipboard.setStringAsync(`https://neijiecave.com/join#invite=${encodeURIComponent(token)}`);
            setInviteMessage("加入链接已复制。请只发给想邀请的人。");
          }); }} />
          <Feedback message={inviteMessage} />
        </> : null}
        {room.status !== "ended" ? <>
          <TextAction label="终止房间" disabled={operation.busy} onPress={() => Alert.alert("终止房间？", "终止后双方都不能继续作答或生成报告。", [
            { text: "取消", style: "cancel" },
            { text: "终止", style: "destructive", onPress: () => { void operation.run(async () => setRoom(await api.end(room.id))); } },
          ])} />
        </> : null}
        {!reportToolsOpen && !operation.questionId ? <Feedback message={operation.error} /> : null}
      </> : null}
    </View>
  </Screen>;
}
