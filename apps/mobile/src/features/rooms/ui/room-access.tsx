import { useRouter } from "expo-router";
import { Fragment, type PropsWithChildren, useEffect, useMemo, useRef, useState } from "react";
import { Text, View } from "react-native";

import { useTheme } from "../../../core/design/theme-provider";
import { Button } from "../../../core/ui/Button";
import { LoadingStatus } from "../../../core/ui/LoadingStatus";
import { Screen } from "../../../core/ui/Screen";
import { HelpText, PageHeader } from "../../../core/ui/page-header";
import { useAuth } from "../../auth/runtime/AuthProvider";
import { getGatewayUrl } from "../../../config/gateway";
import { createRecordedRoomApi } from "../infrastructure/recorded-room-api";
import { useOptionalJourneyRuntime } from "../../journey/runtime/JourneyRuntimeProvider";
import { useAdultDeclaration } from "../../journey/runtime/JourneyRuntimeProvider";
import type { RoomApi } from "../domain/room";
import { createRoomApiClient } from "../infrastructure/room-api-client";

export function useRoomApi(): RoomApi | null {
  const auth = useAuth();
  const runtime = useOptionalJourneyRuntime();
  const accountId = auth.accountId;
  const authRef = useRef(auth);
  authRef.current = auth;
  const capture = useMemo(() => {
    if (!accountId || auth.status !== "signedIn") return null;
    const api = createRoomApiClient({
      baseUrl: getGatewayUrl(),
      getAccessToken: () => authRef.current.getAssistantAccessToken(accountId),
    });
    if (!runtime?.roomHistory) return { api, dispose() {} };
    return createRecordedRoomApi({
      api, repository: runtime.roomHistory, ownerAccountId: accountId,
      isCurrentAccount: () => authRef.current.accountId === accountId && authRef.current.status === "signedIn",
    });
  }, [accountId, auth.status, runtime?.roomHistory]);
  useEffect(() => () => capture?.dispose(), [capture]);
  return capture?.api ?? null;
}

export function RoomAccess({ children, returnTo }: PropsWithChildren<{ returnTo: string }>) {
  const auth = useAuth();
  const adult = useAdultDeclaration();
  const router = useRouter();
  const theme = useTheme();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  if (adult.status === "authorized" && auth.status === "signedIn") return <Fragment key={auth.accountId}>{children}</Fragment>;
  return <Screen contentSafeAreaTop>
    <View style={{ gap: theme.space.md }}>
      <PageHeader title="双人房间" help={<HelpText>双人房间需要每位参与者自行声明成年，并使用自己的账号登录。完成后会回到当前房间入口。</HelpText>} />
      {adult.status !== "authorized" ? <>
        <Text selectable style={{ ...theme.typography.body, color: theme.color.textSecondary }}>每位参与者都需自行声明已满 18 岁。这里仅记录声明，不核验身份或年龄。</Text>
        <Button label="我已年满 18 岁" loading={pending} onPress={() => {
          setPending(true); setError(false);
          void adult.confirmAdult().catch(() => setError(true)).finally(() => setPending(false));
        }} />
      </> : <>
        <Text selectable style={{ ...theme.typography.body, color: theme.color.textSecondary }}>每位参与者都要使用自己的账号登录。登录后会回到当前房间入口。</Text>
        {auth.status === "loading" ? <LoadingStatus message="正在检查账号…" /> : <Button label="登录后继续" onPress={() => router.push({ pathname: "/auth/email", params: { returnTo } })} />}
      </>}
      {error ? <Text accessibilityRole="alert" selectable style={{ ...theme.typography.body, color: theme.color.danger }}>确认失败，请重试。</Text> : null}
    </View>
  </Screen>;
}
