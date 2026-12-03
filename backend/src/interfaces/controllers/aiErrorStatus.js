// src/interfaces/controllers/aiErrorStatus.js

/**
 * Map an error thrown by an AI usecase (or the OpenRouter service) to the HTTP
 * status it should become.
 *
 * Shared by AIController and StagedWordController so the two endpoints cannot
 * drift apart: a change to how AI failures are surfaced should apply to every
 * AI-backed route, not just the one that was being edited.
 *
 * Codes are set with `err.code = "..."` where the error is thrown:
 *   AI_NOT_CONFIGURED  — no API key (OpenRouterService)
 *   AI_TIMEOUT         — request aborted (OpenRouterService)
 *   AI_PROVIDER_ERROR  — non-OK response; `err.status` carries the provider's
 *   AI_TRUNCATED       — ran out of output tokens before producing an answer
 *   AI_EMPTY_RESPONSE  — model returned nothing
 *   PROMPT_INJECTION_DETECTED — input rejected before any API call
 */
function aiErrorStatus(error) {
  switch (error?.code) {
    case "AI_NOT_CONFIGURED":
      return 503;
    case "AI_TIMEOUT":
      return 504;
    case "AI_PROVIDER_ERROR":
      // Surface the provider's own status (401/429/…) so the client sees the
      // real cause rather than a generic 502.
      return error.status || 502;
    case "AI_TRUNCATED":
    case "AI_EMPTY_RESPONSE":
      return 502;
    case "PROMPT_INJECTION_DETECTED":
      return 400;
    default:
      return 400;
  }
}

module.exports = aiErrorStatus;
