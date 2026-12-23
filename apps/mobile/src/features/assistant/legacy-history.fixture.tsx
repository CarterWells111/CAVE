// Exercise the original history provider and page in isolation, without exposing an app route.
import { useRouter } from "expo-router";

import { useAssistantHistorySession } from "./AssistantHistoryProvider";
import { AssistantHistoryPage } from "./assistant-history-page";

export default function LegacyHistoryFixture() {
  const router = useRouter();
  const history = useAssistantHistorySession();
  const returnToChat = () => {
    if (router.canGoBack()) router.back();
    else router.replace("/(tabs)/ai");
  };
  return <AssistantHistoryPage
    conversations={history.conversations}
    activeId={history.activeId}
    loading={history.loading}
    busy={history.busy}
    error={history.error}
    onBack={returnToChat}
    onSelect={id => { history.selectConversation(id); returnToChat(); }}
    onNew={() => { history.newConversation(); returnToChat(); }}
    onDelete={history.removeConversation}
    onMove={history.moveConversation}
    onRetry={history.retry}
  />;
}
