import { ErrorState } from "../../../core/ui/ErrorState";
import { Screen } from "../../../core/ui/Screen";

export function PreferenceActivationError({ onRetry }: { onRetry(): void }) {
  return (
    <Screen contentSafeAreaTop>
      <ErrorState title="暂时无法载入账号设置" message="请重试，确认本机设置后就能继续。" actionLabel="重试" onAction={onRetry} />
    </Screen>
  );
}
