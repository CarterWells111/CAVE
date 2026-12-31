import { useRef, useState } from "react";
import { Keyboard, ScrollView, Switch, Text, TextInput, useWindowDimensions, View } from "react-native";

import { useTheme } from "../../core/design/theme-provider";
import { Button } from "../../core/ui/Button";
import { useScreenBottomPadding } from "../../core/ui/Screen";
import { Card } from "../../core/ui/Card";
import { StatusBanner } from "../../core/ui/StatusBanner";
import { BottomSheet } from "../../core/ui/bottom-sheet";
import { IconTextAction } from "../../core/ui/icon-text-action";
import { PageHeader } from "../../core/ui/page-header";
import { TextAction } from "../../core/ui/text-action";
import type { Library, MemoryEdit, MemoryView } from "../cave-bridge";
import { MemoryConflict } from "./MemoryConflict";
import { formatMemoryDate } from "./MemoryListDate";

type Props = Pick<Library, "updateMemory" | "deleteMemory"> & {
  memory: MemoryView;
  onBack: () => void;
  conflicts?: Library["conflicts"];
  discardConflict?: Library["discardConflict"];
};

export function MemoryDetail({ memory, conflicts, ...props }: Props) {
  const pair = conflicts?.find(({ local, current }) => local.id === memory.id && current.id === memory.id);
  if (!pair) return <Detail key={memory.id} {...props} memory={memory} />;

  // A confirmation or draft is valid only for this exact pair of versions.
  const { current, local } = pair;
  const version = JSON.stringify([memory.id, memory.revision, memory.aiEnabled, local.revision,
    local.aiEnabled, current.revision, current.aiEnabled, !!props.discardConflict]);
  return <Detail key={version} {...props} memory={current} local={local}
    restrictAI={!memory.aiEnabled || !local.aiEnabled} />;
}

function validationError(draft: MemoryEdit) {
  if (!draft.title.trim() || !draft.summary.trim() || draft.timeline.some(item => !item.text.trim()))
    return "请填写标题、最新总结和每一条时间线内容。";
  if (draft.title.trim().length > 120) return "标题不能超过 120 个字符。";
  if (draft.summary.trim().length > 2000) return "最新总结不能超过 2000 个字符。";
  const index = draft.timeline.findIndex(item => item.text.trim().length > 1000);
  return index < 0 ? null : `时间线第 ${index + 1} 条内容不能超过 1000 个字符。`;
}

function Detail({ memory, onBack, updateMemory, deleteMemory, local, restrictAI, discardConflict }:
  Omit<Props, "conflicts"> & { local?: MemoryView; restrictAI?: boolean }) {
  const { color, typography, space, size } = useTheme();
  const paddingBottom = useScreenBottomPadding(112, true);
  const { width, fontScale } = useWindowDimensions();
  const manage = useRef<View>(null);
  const [snapshot, setSnapshot] = useState<MemoryView | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<"delete" | "discard" | null>(null);
  const [draft, setDraft] = useState<MemoryEdit | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const inFlight = useRef(false);
  const conflict = snapshot !== null && (snapshot.revision !== memory.revision ||
    snapshot.aiEnabled !== (memory.aiEnabled && !restrictAI));
  const edit = (patch: Partial<MemoryEdit>) => {
    setDraft(previous => previous && { ...previous, ...patch });
    setFailure(null);
  };
  const open = () => {
    const initial = restrictAI ? { ...memory, aiEnabled: false } : memory;
    setSnapshot(initial);
    setDraft(initial);
    setConfirm(null);
    setFailure(null);
  };
  const close = () => {
    setSnapshot(null);
    setDraft(null);
    setFailure(null);
    setConfirm(null);
  };
  const requestClose = () => {
    if (inFlight.current) return;
    Keyboard.dismiss();
    if (confirm && !conflict) {
      setConfirm(null);
      setFailure(null);
    } else if (draft !== snapshot && !conflict) {
      setConfirm("discard");
    } else close();
  };

  async function submit() {
    if (!snapshot || !draft || conflict || inFlight.current || confirm === "discard") return;
    Keyboard.dismiss();
    const deleting = confirm === "delete";
    const invalid = !deleting && validationError(draft);
    if (invalid) {
      setFailure(invalid);
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setFailure(null);
    try {
      if (deleting) {
        await deleteMemory(snapshot.id, snapshot.revision);
      } else {
        await updateMemory(snapshot.id, snapshot.revision, {
          title: draft.title.trim(),
          summary: draft.summary.trim(),
          aiEnabled: draft.aiEnabled,
          timeline: draft.timeline.map(({ id, date, text }) => ({ id, date, text: text.trim() })),
        });
      }
      close();
    } catch {
      setFailure(deleting ? "删除失败，请重试。" : "保存失败，请重试。");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  const body = { ...typography.body, color: color.text };
  const caption = { ...typography.caption, color: color.textSecondary };
  const heading = { ...typography.cardTitle, color: color.primary };
  const manageAction = <TextAction ref={manage} label="管理" onPress={open} />;
  return <>
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{ paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom, gap: space.md }}
    >
      {Math.min(width, size.readableContentMax) < 120 + 158 * fontScale ? <>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <IconTextAction icon="chevron-back" iconOnly label="返回" onPress={onBack} />
          {manageAction}
        </View>
        <PageHeader title="记忆详情" />
      </> : <PageHeader title="记忆详情" onBack={onBack} actions={manageAction} />}
      <View style={{ gap: space.sm }}>
        <Text style={caption}>{memory.category} · {formatMemoryDate(memory.updatedAt)} 更新</Text>
        <Text accessibilityRole="header" selectable style={{ ...typography.heading, color: color.text }}>{memory.title}</Text>
        {!memory.aiEnabled ? <Text style={caption}>已关闭 AI 查看</Text> : null}
      </View>
      {local ? <MemoryConflict current={memory} local={local} onEdit={open}
        needsConsent={!!restrictAI && memory.aiEnabled} discardConflict={discardConflict} /> : null}
      <Card accessible={false}>
        <Text accessibilityRole="header" style={heading}>最新总结</Text>
        <Text selectable style={body}>{memory.summary}</Text>
      </Card>
      <Text accessibilityRole="header" style={heading}>时间线</Text>
      {memory.timeline.length === 0 ? <Text style={caption}>暂时没有记录</Text> : null}
      {memory.timeline.map(item => (
        <View key={item.id} style={{ gap: space.xs, borderLeftWidth: 2, borderLeftColor: color.interactiveBorder, paddingLeft: space.md }}>
          <Text style={caption}>{formatMemoryDate(item.date)}</Text>
          <Text selectable style={body}>{item.text}</Text>
        </View>
      ))}
    </ScrollView>
    <BottomSheet
      title="管理记忆"
      visible={draft !== null}
      returnFocusRef={manage}
      dismissible={!busy}
      onClose={requestClose}
    >
      {conflict && !busy ? <>
        <StatusBanner variant="warning" message="这条记忆已有更新。请载入最新内容后重新编辑，当前修改会丢失。" />
        <Button label="载入最新内容" onPress={open} />
      </> : confirm === "delete" ? <>
        <Text style={body}>确定删除这条记忆吗？删除后无法恢复，完整对话仍会保留。</Text>
        {failure ? <StatusBanner variant="error" message={failure} /> : null}
        <Button label="确认删除" loading={busy} loadingLabel="正在删除" onPress={submit} />
        <TextAction label="取消删除" disabled={busy} onPress={requestClose} />
      </> : confirm === "discard" ? <>
        <Text style={body}>还有修改没有保存。要放弃这些修改吗？</Text>
        <Button label="继续编辑" onPress={requestClose} />
        <TextAction label="放弃修改" onPress={close} />
      </> : draft ? <>
        {local ? <Text style={caption}>你正在编辑同步版。请手动补入想保留的本地修改。</Text> : null}
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
          <Text style={{ ...body, flex: 1 }}>允许 AI 查看</Text>
          <Switch
            accessibilityLabel="允许 AI 查看"
            accessibilityRole="switch"
            trackColor={{ false: color.border, true: color.primary }}
            thumbColor={color.onPrimary}
            accessibilityState={{ checked: draft.aiEnabled, disabled: busy }}
            disabled={busy}
            value={draft.aiEnabled}
            onValueChange={aiEnabled => edit({ aiEnabled })}
          />
        </View>
        <Text style={caption}>关闭并保存后，AI 将无法查看这条记忆。你仍可以在这里查看和修改。</Text>
        <Field label="标题" value={draft.title} disabled={busy} onChange={title => edit({ title })} />
        <Field label="最新总结" value={draft.summary} disabled={busy} onChange={summary => edit({ summary })} />
        {draft.timeline.map((item, index) => (
          <Field
            key={item.id}
            label={`时间线 ${index + 1} · ${formatMemoryDate(item.date)}`}
            value={item.text}
            disabled={busy}
            onChange={text => edit({
              timeline: draft.timeline.map(entry => entry.id === item.id ? { ...entry, text } : entry),
            })}
          />
        ))}
        {failure ? <StatusBanner variant="error" message={failure} /> : null}
        <Button label="保存修改" loading={busy} loadingLabel="正在保存" onPress={submit} />
        <TextAction label="删除记忆" disabled={busy} onPress={() => {
          Keyboard.dismiss();
          setFailure(null);
          setConfirm("delete");
        }} />
      </> : null}
    </BottomSheet>
  </>;
}

function Field({ label, value, disabled, onChange }: {
  label: string;
  value: string;
  disabled: boolean;
  onChange: (text: string) => void;
}) {
  const { color, typography, radius, space, size, border } = useTheme();
  return <View style={{ gap: space.xs }}>
    <Text style={{ ...typography.caption, color: color.textSecondary }}>{label}</Text>
    <TextInput
      accessibilityLabel={label}
      autoCorrect={false}
      editable={!disabled}
      multiline
      onChangeText={onChange}
      scrollEnabled={false}
      style={{
        ...typography.body, color: color.text, backgroundColor: color.surface, textAlignVertical: "top",
        borderColor: color.border, borderWidth: border.width, borderRadius: radius.sm,
        minHeight: size.minimumTouchTarget, padding: space.compact,
      }}
      value={value}
    />
  </View>;
}
