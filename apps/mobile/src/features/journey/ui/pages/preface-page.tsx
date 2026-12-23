import { useState } from "react";

import { useEffectiveAddressPreference } from "../../../account/runtime/AccountPreferencesProvider";
import type { AddressPreference } from "../../domain/types";
import { PrefaceWelcomeSheet } from "./preface-welcome-sheet";

export function PrefacePage({
  actionLabel,
  legacyAddress,
  onConfirm,
  onSignIn,
}: {
  actionLabel: string;
  legacyAddress?: AddressPreference | undefined;
  onConfirm(): void | Promise<void>;
  onSignIn?: (() => void) | undefined;
}) {
  const address = useEffectiveAddressPreference(legacyAddress);
  const [saving, setSaving] = useState(false);
  return (
    <PrefaceWelcomeSheet
      actionLabel={actionLabel}
      preference={address}
      visible
      onSignIn={saving ? undefined : onSignIn}
      onConfirm={async () => {
        setSaving(true);
        try {
          await onConfirm();
        } finally {
          setSaving(false);
        }
      }}
    />
  );
}
