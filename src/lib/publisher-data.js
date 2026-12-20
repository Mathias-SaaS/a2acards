/** Convert only JSON primitives; publisher objects may override toString/valueOf. */
export function safeDisplayText(value) {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") return String(value);
  return "";
}

/** Keep malformed skill objects visible to the schema validator, but not null/array entries in displays. */
export function publisherSkills(card) {
  if (!Array.isArray(card?.skills)) return [];
  return card.skills.filter((skill) => skill !== null && typeof skill === "object" && !Array.isArray(skill));
}
