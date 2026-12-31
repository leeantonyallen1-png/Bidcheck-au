export const ANALYSIS_UNAVAILABLE_MESSAGE =
  "Analysis temporarily unavailable. Your purchase is still credited, so you can re-run this analysis later at no charge.";

export type ProviderFailure = {
  retryable: boolean;
  contentIssue: boolean;
  code: string;
  status: number | null;
};

export class AnalysisUnavailableError extends Error {
  code: string;

  constructor(code: string, message = ANALYSIS_UNAVAILABLE_MESSAGE) {
    super(message);
    this.name = "AnalysisUnavailableError";
    this.code = code;
  }
}

export class ProviderRequestError extends Error {
  status: number;
  body: string;

  constructor(status: number, body: string) {
    super(`provider ${status}`);
    this.name = "ProviderRequestError";
    this.status = status;
    this.body = body;
  }
}

export function classifyProviderFailure(status: number | null, body: string): ProviderFailure {
  const text = body.toLowerCase();
  if (/credit balance is too low|insufficient(?:\s+\w+)?\s+credit|billing/.test(text)) {
    return { retryable: false, contentIssue: false, code: "PROVIDER_CREDIT", status };
  }
  if (status === 401 || status === 403 || /invalid.?api.?key|authentication|unauthorized|permission/.test(text)) {
    return { retryable: false, contentIssue: false, code: "PROVIDER_AUTH", status };
  }
  if (status != null && status >= 400 && status < 500) {
    const contentIssue = /content|moderation|policy|too long|prompt|invalid_request_error/.test(text) && !/credit|auth|api key|billing/.test(text);
    if (contentIssue && !/credit balance is too low/.test(text)) {
      return { retryable: false, contentIssue: true, code: "PROVIDER_CONTENT", status };
    }
    return { retryable: false, contentIssue: false, code: `PROVIDER_HTTP_${status}`, status };
  }
  return { retryable: true, contentIssue: false, code: status ? `PROVIDER_HTTP_${status}` : "PROVIDER_UNAVAILABLE", status };
}

export function classifyThrownProviderError(error: unknown): ProviderFailure | null {
  if (error instanceof AnalysisUnavailableError) {
    return { retryable: false, contentIssue: false, code: error.code, status: null };
  }
  if (error instanceof ProviderRequestError) {
    return classifyProviderFailure(error.status, error.body);
  }
  if (error instanceof Error) {
    const status = Number(error.message.match(/\b(4\d\d|5\d\d)\b/)?.[1] ?? "");
    if (/credit balance is too low|PROVIDER_CREDIT|PROVIDER_AUTH/i.test(error.message) || (status >= 400 && status < 500)) {
      return classifyProviderFailure(Number.isFinite(status) ? status : 400, error.message);
    }
  }
  return null;
}

export function isFatalProviderFailure(failure: ProviderFailure | null | undefined): boolean {
  return Boolean(failure && !failure.retryable && !failure.contentIssue);
}

export async function alertOps(code: string, detail: string): Promise<void> {
  console.error("OPS_ALERT", code, detail);
  const to = process.env.ALERT_EMAIL?.trim();
  const key = process.env.RESEND_API_KEY?.trim();
  if (!to || !key) return;
  try {
    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: "BidCheck AU <hello@bidcheck.au>",
        to: [to],
        subject: `BidCheck AU ops alert: ${code}`,
        text: `${code}\n${detail}`,
      }),
    });
  } catch (error) {
    console.error("OPS_ALERT email failed", error instanceof Error ? error.message : "unknown error");
  }
}
