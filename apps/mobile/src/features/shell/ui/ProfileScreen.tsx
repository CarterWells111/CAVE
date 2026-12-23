import { View } from "react-native";

import { useTheme } from "../../../core/design/theme-provider";
import { IconTextAction } from "../../../core/ui/icon-text-action";
import { ActionRow } from "../../../core/ui/action-row";
import { PageHeader } from "../../../core/ui/page-header";
import { AccountProfileCard } from "../../account/ui/AccountProfileCard";

export type ProfileScreenProps = Readonly<{
  account: {
    status: "signedOut" | "loading" | "ready" | "error";
    email?: string;
    profile?: { displayName: string; avatarUri?: string };
    onSignIn?(): void;
    onRetry?(): void;
  };
  onBack(): void;
  onOpenMemory(): void;
  onOpenRooms(): void;
  onOpenSettings(): void;
}>;

export function ProfileScreen({ account, onBack, onOpenMemory, onOpenRooms, onOpenSettings }: ProfileScreenProps) {
  const theme = useTheme();
  return <View style={{ flexGrow: 1, gap: theme.space.lg, minWidth: 0, width: "100%" }}>
    <PageHeader title="我的" onBack={onBack}
      actions={<IconTextAction icon="settings-outline" iconOnly label="设置" onPress={onOpenSettings} />} />
    <AccountProfileCard
      {...(account.profile?.avatarUri === undefined ? {} : { avatarUri: account.profile.avatarUri })}
      {...(account.profile?.displayName === undefined ? {} : { displayName: account.profile.displayName })}
      {...(account.email === undefined ? {} : { email: account.email })}
      {...(account.onSignIn === undefined ? {} : { onSignIn: account.onSignIn })}
      {...(account.onRetry === undefined ? {} : { onRetry: account.onRetry })}
      readOnly status={account.status}
    />
    <View style={{ gap: theme.space.md }}>
      <ActionRow title="记忆卡片" onPress={onOpenMemory} />
      <ActionRow title="双人空间" onPress={onOpenRooms} />
    </View>
  </View>;
}
