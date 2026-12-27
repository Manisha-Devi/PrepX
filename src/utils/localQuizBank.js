export function parseLocalQuizBank(text) {
  const payload = JSON.parse(text);
  if (Array.isArray(payload)) return { questions: payload };
  if (!payload || !Array.isArray(payload.questions)) throw new Error("Expected a questions array or a server-format question bank");
  const metadata = payload.metadata;
  if (metadata != null && (typeof metadata !== "object" || Array.isArray(metadata))) throw new Error("Invalid metadata");
  return { questions: payload.questions, metadata };
}
