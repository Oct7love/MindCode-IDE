import { providerOptions, initialProvider, type ProviderView } from "../../shared/models/providers";
import { useProviderStore, reconcile } from "../../renderer/stores/useProviderStore";
import { useAIStore } from "../../renderer/stores/useAIStore";

export const rows: ProviderView[] = (["anthropic", "openai"] as const).map((kind) => ({
  ...initialProvider(kind),
  id: kind,
  revision: "v1",
  last4: "1234",
}));
export const choices = providerOptions(rows);
export function useFixtureProviders(): void {
  const modelByMode = reconcile(providerOptions(rows.slice(0, 1)), {});
  useProviderStore.setState({ rows, loaded: true, options: choices });
  useAIStore.setState({ modelByMode, model: modelByMode.chat });
}
