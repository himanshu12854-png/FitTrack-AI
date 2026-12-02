export interface GatewayModelInfo {
  id: string;
  enabled?: boolean;
  unavailable_reason?: string;
  recovery_url?: string;
}

/**
 * Lists models from the branch-scoped Neon AI Gateway (`NEON_AI_GATEWAY_BASE_URL`).
 */
export async function listGatewayModels(): Promise<{
  ok: boolean;
  status: number;
  modelsCount: number;
  enabledCount: number;
  unavailableReason?: string;
  recoveryUrl?: string;
}> {
  const baseUrl = process.env.NEON_AI_GATEWAY_BASE_URL;
  const token = process.env.NEON_AI_GATEWAY_TOKEN;
  if (!baseUrl || !token) {
    throw new Error('NEON_AI_GATEWAY_BASE_URL or NEON_AI_GATEWAY_TOKEN is not configured.');
  }

  const res = await fetch(`${baseUrl}/v1/models`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
    cache: 'no-store',
  });

  const data = (await res.json()) as { data?: GatewayModelInfo[] };
  const models = Array.isArray(data?.data) ? data.data : [];
  const enabledModels = models.filter((m) => m.enabled !== false);
  const firstDisabled = models.find((m) => m.enabled === false);

  return {
    ok: res.ok && enabledModels.length > 0,
    status: res.status,
    modelsCount: models.length,
    enabledCount: enabledModels.length,
    unavailableReason: firstDisabled?.unavailable_reason,
    recoveryUrl: firstDisabled?.recovery_url,
  };
}

/**
 * Sends a chat completion request through the Neon AI Gateway (`/v1/chat/completions`).
 */
export async function callGatewayChatCompletion(params: {
  model?: string;
  systemPrompt?: string;
  messages: Array<{ role: 'user' | 'assistant' | 'system'; content: string }>;
  maxTokens?: number;
}): Promise<{
  ok: boolean;
  status: number;
  text?: string;
  error?: string;
  unavailableReason?: string;
  recoveryUrl?: string;
}> {
  const baseUrl = process.env.NEON_AI_GATEWAY_BASE_URL;
  const token = process.env.NEON_AI_GATEWAY_TOKEN;
  if (!baseUrl || !token) {
    throw new Error('NEON_AI_GATEWAY_BASE_URL or NEON_AI_GATEWAY_TOKEN is not configured.');
  }

  const payloadMessages = params.systemPrompt
    ? [{ role: 'system' as const, content: params.systemPrompt }, ...params.messages]
    : params.messages;

  const res = await fetch(`${baseUrl}/v1/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: params.model ?? 'gemini-3-flash',
      messages: payloadMessages,
      max_tokens: params.maxTokens ?? 400,
    }),
  });

  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    error?: { message?: string; unavailable_reason?: string; recovery_url?: string };
    unavailable_reason?: string;
    recovery_url?: string;
  };

  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      error: json.error?.message || `AI Gateway returned HTTP ${res.status}`,
      unavailableReason: json.unavailable_reason || json.error?.unavailable_reason,
      recoveryUrl: json.recovery_url || json.error?.recovery_url,
    };
  }

  const text = json.choices?.[0]?.message?.content ?? '';
  return { ok: true, status: res.status, text };
}
