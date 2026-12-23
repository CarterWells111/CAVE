import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Animated,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Pressable,
  Text,
  useAnimatedValue,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useReducedMotion } from "../../core/design/motion-preferences";
import { useTheme } from "../../core/design/theme-provider";
import { IconTextAction } from "../../core/ui/icon-text-action";
import type { OverlayProps, PanelSize } from "../cave-bridge";
import { CaveChat } from "./CaveChat";
import { CaveLauncher } from "./CaveLauncher";

function showEmergencyHelp() {
  Alert.alert("紧急求助", [
    "如果你或他人正面临人身危险，请尽快联系当地紧急服务，不要等待 AI 回复。",
    "在安全的情况下，远离危险，找身边可信的人陪你。可以告诉对方：",
    "“我现在需要帮助。我在____，请马上帮我联系紧急服务。”",
  ].join("\n\n"), [{ text: "关闭" }]);
}

export function CaveAiOverlay(props: OverlayProps) {
  if (props.panel === "closed") return <CaveLauncher {...props} />;
  return <OpenPanel {...props} panel={props.panel} />;
}

function OpenPanel(props: OverlayProps & { panel: "half" | "full" }) {
  const { panel, onPanelChange, onOpenMemory, onNewConversation, busy, draft } = props;
  const { color, radius, space, size, border, motion, typography } = useTheme();
  const { height } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const full = panel === "full";
  const [composerFocused, setComposerFocused] = useState(false);
  const [conversationRevision, setConversationRevision] = useState(0);
  const confirmation = useRef(0);
  const newConversation = useRef(onNewConversation);
  useLayoutEffect(() => { newConversation.current = onNewConversation; }, [onNewConversation]);
  const canStart = !busy && !!onNewConversation;
  // A native alert can outlive this panel or the draft it was opened for.
  useLayoutEffect(() => () => { confirmation.current++; }, [canStart, draft]);
  const requestConversation = () => {
    if (!canStart) return;
    const ticket = ++confirmation.current;
    const start = () => {
      if (confirmation.current !== ticket || !newConversation.current) return;
      confirmation.current++;
      newConversation.current();
      setConversationRevision(value => value + 1);
    };
    if (!draft.trim()) return start();
    Alert.alert("开启新会话？", "继续后，尚未发送的草稿将被清除。", [
      { text: "取消", style: "cancel" },
      { text: "放弃草稿并开启", style: "destructive", onPress: start },
    ]);
  };
  const target = full ? 100 : 60;
  const percent = useAnimatedValue(target);
  const panelHeight = useMemo(() => percent.interpolate({
    inputRange: [0, 100], outputRange: ["0%", "100%"],
  }), [percent]);
  const snap = useCallback(() => {
    if (reducedMotion) {
      percent.setValue(target);
    } else {
      Animated.timing(percent, {
        toValue: target, duration: motion.duration.standard, useNativeDriver: false,
      }).start();
    }
  }, [motion, percent, reducedMotion, target]);

  useEffect(() => {
    snap();
    return () => percent.stopAnimation();
  }, [percent, snap]);

  const change = useCallback((next: PanelSize) => {
    if (next !== "full") Keyboard.dismiss();
    onPanelChange(next);
  }, [onPanelChange]);

  // Capture vertical movement on the handle only. The nested button still
  // receives taps, and the conversation owns its own scrolling gestures.
  const drag = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, { dx, dy }) =>
      Math.abs(dy) > 5 && Math.abs(dy) > Math.abs(dx),
    onPanResponderMove: (_, { dy }) => {
      if (!reducedMotion) percent.setValue(Math.max(50, Math.min(100, target - dy * 100 / height)));
    },
    onPanResponderTerminate: snap,
    onPanResponderRelease: (_, { dy }) => {
      if (dy > 95 || (!full && dy > 18)) change("closed");
      else if (full && dy > 18) change("half");
      else if (!full && dy < -18) change("full");
      else snap();
    },
  }), [change, full, height, percent, reducedMotion, snap, target]);

  const close = useCallback(() => change("closed"), [change]);
  const openMemory = useCallback((id?: string) => {
    close();
    if (id === undefined) onOpenMemory();
    else onOpenMemory(id);
  }, [close, onOpenMemory]);
  const openRooms = () => {
    close();
    props.onOpenRooms();
  };

  return (
    <Modal
      testID="cave-ai-modal"
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      animationType={reducedMotion ? "none" : "fade"}
      onRequestClose={close}
    >
      <View
        accessibilityViewIsModal
        style={{ flex: 1, justifyContent: "flex-end", backgroundColor: color.scrim }}
      >
        {!full && (
          <Pressable accessibilityRole="button" accessibilityLabel="收起 AI" style={{ flex: 1 }} onPress={close} />
        )}
        <Animated.View
          testID="cave-ai-panel"
          onAccessibilityEscape={close}
          style={{
            height: panelHeight,
            backgroundColor: color.surface,
            borderTopLeftRadius: full ? 0 : radius.sheet,
            borderTopRightRadius: full ? 0 : radius.sheet,
            overflow: "hidden",
          }}
        >
          <SafeAreaView
            testID="cave-ai-safe-area"
            style={{ flex: 1 }}
            edges={full ? ["top", "left", "right", "bottom"] : ["left", "right", "bottom"]}
          >
            <View style={{
              flexDirection: "row", alignItems: "center", justifyContent: "space-between",
              paddingHorizontal: space.sm, borderBottomWidth: border.width, borderBottomColor: color.borderSoft,
            }}>
              <View style={{ flex: 1, flexDirection: "row", gap: space.xs }}>
                <IconTextAction icon="people-outline" iconOnly label="双人空间" onPress={openRooms} />
                <IconTextAction icon="layers-outline" iconOnly label="记忆卡片" onPress={() => openMemory()} />
              </View>
              <View {...drag.panHandlers}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={full ? "返回半屏" : "展开全屏"}
                  onPress={() => change(full ? "half" : "full")}
                  style={{ minHeight: size.minimumTouchTarget, paddingTop: space.compact, paddingHorizontal: space.md }}
                >
                  <View style={{ width: 43, height: 4, borderRadius: radius.pill, backgroundColor: color.textTertiary }} />
                </Pressable>
              </View>
              <View style={{ flex: 1, flexDirection: "row", justifyContent: "flex-end", gap: space.xs }}>
                <IconTextAction
                  icon="create-outline" iconOnly label="开启新会话"
                  disabled={!canStart} onPress={requestConversation}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="紧急求助"
                  accessibilityHint="查看离线求助指引，不会自动拨号或发送消息"
                  onPress={showEmergencyHelp}
                  style={({ pressed }) => ({
                    minHeight: size.minimumTouchTarget, minWidth: size.minimumTouchTarget,
                    alignItems: "center", justifyContent: "center", opacity: pressed ? 0.7 : 1,
                  })}
                >
                  <Text style={[typography.label, { color: color.primary }]}>求助</Text>
                </Pressable>
              </View>
            </View>
            {/* Keyboard events from a departing screen must never resize the sheet. */}
            <KeyboardAvoidingView
              testID="cave-ai-keyboard"
              enabled={full && composerFocused}
              behavior="padding"
              style={{ flex: 1 }}
            >
              <CaveChat
                {...props} conversationRevision={conversationRevision}
                onComposerFocusChange={setComposerFocused}
                onPanelChange={change} onOpenRooms={openRooms} onOpenMemory={openMemory}
              />
            </KeyboardAvoidingView>
          </SafeAreaView>
        </Animated.View>
      </View>
    </Modal>
  );
}
