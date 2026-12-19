import { useRef, type PropsWithChildren, type RefObject } from "react";
import {
  AccessibilityInfo,
  findNodeHandle,
  KeyboardAvoidingView,
  Modal,
  ScrollView,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useTheme } from "../design/theme-provider";
import { useReducedMotion } from "../design/motion-preferences";
import { TextAction } from "./text-action";
import { IconTextAction } from "./icon-text-action";

export type BottomSheetProps = PropsWithChildren<{
  visible: boolean;
  title: string;
  onClose: () => void;
  onInitialFocus?: () => void;
  onDismiss?: () => void;
  onRestoreFocus?: () => void;
  returnFocusRef?: RefObject<View | null> | undefined;
  closeLabel?: string;
  hideHeader?: boolean;
  dismissible?: boolean;
  reducedMotion?: boolean | undefined;
  resolveFocusHandle?: typeof findNodeHandle;
}>;

export function BottomSheet({
  children,
  visible,
  title,
  onClose,
  onInitialFocus,
  onDismiss,
  onRestoreFocus,
  returnFocusRef,
  closeLabel = `关闭${title}`,
  hideHeader = false,
  dismissible = true,
  reducedMotion,
  resolveFocusHandle = findNodeHandle,
}: BottomSheetProps) {
  const theme = useTheme();
  const systemReducedMotion = useReducedMotion();
  const shouldReduceMotion = reducedMotion ?? systemReducedMotion;
  const closeRef = useRef<View>(null);
  const titleRef = useRef<Text>(null);

  const handleShow = () => {
    if (!hideHeader) {
      const focusTarget = dismissible ? closeRef.current : titleRef.current;
      const focusNode = resolveFocusHandle(focusTarget);
      if (focusNode !== null) AccessibilityInfo.setAccessibilityFocus(focusNode);
    }
    onInitialFocus?.();
  };
  const handleModalDismiss = () => {
    const returnNode = resolveFocusHandle(returnFocusRef?.current ?? null);
    if (returnNode !== null) AccessibilityInfo.setAccessibilityFocus(returnNode);
    onRestoreFocus?.();
    onDismiss?.();
  };

  const handleRequestClose = () => {
    if (dismissible) onClose();
  };

  return (
    <Modal
      animationType={shouldReduceMotion ? "none" : "fade"}
      onDismiss={handleModalDismiss}
      onRequestClose={handleRequestClose}
      onShow={handleShow}
      testID="bottom-sheet-modal"
      transparent
      visible={visible}
    >
      <KeyboardAvoidingView
        behavior={process.env.EXPO_OS === "ios" ? "padding" : undefined}
        style={{ flex: 1, justifyContent: "flex-end", backgroundColor: theme.color.scrim }}
      >
        <SafeAreaView
          edges={["bottom"]}
          style={{
            alignSelf: "center",
            backgroundColor: theme.color.canvasRaised,
            borderColor: theme.color.borderSoft,
            borderCurve: "continuous",
            borderTopWidth: theme.border.width,
            borderTopLeftRadius: theme.radius.sheet,
            borderTopRightRadius: theme.radius.sheet,
            maxHeight: "78%",
            maxWidth: theme.size.readableContentMax,
            width: "100%",
          }}
          testID="bottom-sheet-safe-area"
        >
          <View
            accessibilityLabel={title}
            accessibilityViewIsModal
            onAccessibilityEscape={handleRequestClose}
            style={{ flexShrink: 1, paddingHorizontal: theme.space.card, paddingTop: theme.space.md }}
            testID="bottom-sheet-panel"
          >
            {!hideHeader ? (
              <View style={{ alignItems: "center", flexDirection: "row", gap: theme.space.sm, justifyContent: "space-between",
                paddingBottom: theme.space.compact, borderBottomColor: theme.color.borderSoft, borderBottomWidth: theme.border.width }}>
                <Text ref={titleRef} accessibilityRole="header" style={{ ...theme.typography.heading, color: theme.color.text, flex: 1, flexShrink: 1 }}>
                  {title}
                </Text>
                {dismissible ? closeLabel === `关闭${title}`
                  ? <IconTextAction ref={closeRef} icon="close-outline" iconOnly label={closeLabel} onPress={handleRequestClose} />
                  : <TextAction ref={closeRef} label={closeLabel} onPress={handleRequestClose} />
                  : null}
              </View>
            ) : null}
            <ScrollView
              automaticallyAdjustKeyboardInsets
              contentContainerStyle={{ gap: theme.space.md, paddingBottom: theme.space.card, paddingTop: theme.space.compact }}
              horizontal={false}
              keyboardShouldPersistTaps="handled"
              testID="bottom-sheet-scroll"
            >
              {children}
            </ScrollView>
          </View>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
}
