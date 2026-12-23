import { Ionicons } from "@expo/vector-icons";
import { forwardRef, useState } from "react";
import { Text, TextInput, type TextInputProps, View } from "react-native";

import { useTheme } from "../../../core/design/theme-provider";
import { IconTextAction } from "../../../core/ui/icon-text-action";

type Props = TextInputProps & {
  label: string;
  leadingIcon?: "mail-outline" | "lock-closed-outline";
  password?: boolean;
  warning?: string;
};

export const AuthField = forwardRef<TextInput, Props>(function AuthField(
  { label, leadingIcon, password, warning, onBlur, onFocus, style, ...props }, ref,
) {
  const theme = useTheme();
  const [focused, setFocused] = useState(false);
  const [visible, setVisible] = useState(false);
  return <View style={{ gap: theme.space.sm }}>
    {!leadingIcon ? <Text style={{ ...theme.typography.button, color: theme.color.text }}>{label}</Text> : null}
    <View style={{
      flexDirection: "row", alignItems: "center",
      borderWidth: theme.border.width, borderRadius: theme.radius.control, borderCurve: "continuous",
      borderColor: warning ? theme.color.error : focused ? theme.color.primary : leadingIcon ? theme.color.border : theme.color.interactiveBorder,
      outlineWidth: focused ? theme.border.width : 0, outlineColor: theme.color.primary,
      backgroundColor: theme.color.surface, paddingHorizontal: theme.space.sm,
      paddingLeft: leadingIcon ? theme.space.md : theme.space.sm,
    }}>
      {leadingIcon ? <Ionicons accessible={false} name={leadingIcon} color={theme.color.textSecondary} size={theme.size.icon} /> : null}
      <TextInput
        placeholder={label}
        {...props}
        ref={ref}
        accessibilityLabel={label}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardAppearance={theme.name}
        placeholderTextColor={theme.color.textMuted}
        secureTextEntry={password && !visible}
        onFocus={event => { setFocused(true); onFocus?.(event); }}
        onBlur={event => { setFocused(false); onBlur?.(event); }}
        style={[{
          ...theme.typography.body,
          minHeight: theme.size.primaryActionHeight, minWidth: 0, flex: 1,
          backgroundColor: theme.color.surface, color: theme.color.text,
          ...(leadingIcon ? { borderRadius: theme.radius.control } : {}),
          paddingHorizontal: theme.space.sm, paddingVertical: 0, textAlignVertical: "center", includeFontPadding: false,
        }, style]}
      />
      {password ? <IconTextAction
        iconOnly icon={visible ? "eye-off-outline" : "eye-outline"}
        label={visible ? "隐藏密码" : "显示密码"}
        disabled={props.editable === false}
        onPress={() => setVisible(value => !value)}
      /> : null}
    </View>
    {warning ? <Text accessibilityRole="alert" style={{ ...theme.typography.caption, color: theme.color.error }}>{warning}</Text> : null}
  </View>;
});
