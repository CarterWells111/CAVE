import { useRef, useState } from "react";
import { Switch, Text, View } from "react-native";

import { useTheme } from "../../core/design/theme-provider";
import { Button } from "../../core/ui/Button";
import { Card } from "../../core/ui/Card";
import { StatusBanner } from "../../core/ui/StatusBanner";
import { BottomSheet } from "../../core/ui/bottom-sheet";
import { TextAction } from "../../core/ui/text-action";
import type { Library, MemoryView } from "../cave-bridge";
import { formatMemoryDate } from "./MemoryListDate";

type Props = {
  local: MemoryView;
  current: MemoryView;
  needsConsent: boolean;
  discardConflict: Library["discardConflict"];
  onEdit: () => void;
};

export function MemoryConflict({ current, local, needsConsent, discardConflict, onEdit }: Props) {
  const { color, typography, space } = useTheme();
  const [expanded, setExpanded] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const pending = useRef(false);
  const trigger = useRef<View>(null);
  const body = { ...typography.body, color: color.text };
  const close = () => {
    if (pending.current) return;
    setFailed(false);
    setConfirming(false);
    setConsent(false);
  };
  async function keepCurrent() {
    if (!confirming || !discardConflict || pending.current || (needsConsent && !consent)) return;
    pending.current = true;
    setBusy(true);
    setFailed(false);
    try {
      await discardConflict(current.id, current.revision);
      setConsent(false);
      setConfirming(false);
      setExpanded(false);
    } catch {
      setFailed(true);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return <Card accessible={false}>
    <Text accessibilityRole="header" style={{ ...typography.cardTitle, color: color.warning }}>本地修改尚未同步</Text>
    <Text style={body}>同步版也有更新。你可以对比两个版本，再决定保留哪些内容。</Text>
    <TextAction label={expanded ? "收起对比" : "对比两个版本"} onPress={() => setExpanded(!expanded)} />
    {expanded ? <>
      <Version title="本地未提交的修改" memory={local} />
      <Version title="同步版" memory={current} />
      <Button label="手动编辑同步版" onPress={onEdit} />
      {discardConflict ? <TextAction ref={trigger} label="保留同步版" onPress={() => setConfirming(true)} /> : null}
    </> : null}
    <BottomSheet title="保留同步版" visible={confirming} dismissible={!busy} onClose={close} returnFocusRef={trigger}>
      <Text style={body}>本地未提交的修改将被丢弃，无法恢复。确定只保留同步版吗？</Text>
      {needsConsent ? <>
        <Text style={body}>本地已关闭 AI 查看，同步版允许 AI 查看。若想保持关闭，请取消并选择“手动编辑同步版”。</Text>
        <View style={{ flexDirection: "row", gap: space.sm, alignItems: "center" }}>
          <Text style={{ ...body, flex: 1 }}>重新允许 AI 查看</Text>
          <Switch accessibilityRole="switch" accessibilityLabel="重新允许 AI 查看"
            trackColor={{ false: color.border, true: color.primary }}
            thumbColor={color.onPrimary}
            accessibilityState={{ checked: consent, disabled: busy }}
            value={consent} onValueChange={setConsent} disabled={busy} />
        </View>
      </> : null}
      {failed ? <StatusBanner variant="error" message="未能保留同步版，请重试。" /> : null}
      <Button label="确认保留同步版" onPress={keepCurrent} disabled={needsConsent && !consent}
        loading={busy} loadingLabel="正在保留同步版" />
      <TextAction label="取消" onPress={close} disabled={busy} />
    </BottomSheet>
  </Card>;
}

function Version({ title, memory }: { title: string; memory: MemoryView }) {
  const { color, space, typography } = useTheme();
  const caption = { ...typography.caption, color: color.textSecondary };
  const body = { ...typography.body, color: color.text };
  return <View style={{ gap: space.sm, borderTopWidth: 1, borderTopColor: color.border, paddingTop: space.md }}>
    <Text accessibilityRole="header" style={{ ...typography.cardTitle, color: color.primary }}>{title}</Text>
    <Text style={caption}>{memory.category} · {formatMemoryDate(memory.updatedAt)} 更新</Text>
    <Text style={caption}>{memory.aiEnabled ? "允许 AI 查看" : "已关闭 AI 查看"}</Text>
    <Text selectable style={body}>{memory.title}</Text>
    <Text selectable style={body}>{memory.summary}</Text>
    {memory.timeline.map(item => (
      <Text key={item.id} selectable style={body}>
        <Text style={caption}>{formatMemoryDate(item.date)} · </Text>{item.text}
      </Text>
    ))}
  </View>;
}
