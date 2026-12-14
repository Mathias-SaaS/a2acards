// Catalog of the checks run by validateAgentCard in a2a-validator.js.
// Each issue the validator reports carries a `rule` that matches one `id` here.
// The prerender turns every entry into a page at /validator/rules/<id>/.

const SPEC = "https://a2a-protocol.org/latest/specification/";
const CARD_SPEC = `${SPEC}#441-agentcard`;
const PROVIDER_SPEC = `${SPEC}#442-agentprovider`;
const CAPABILITIES_SPEC = `${SPEC}#443-agentcapabilities`;
const SKILL_SPEC = `${SPEC}#445-agentskill`;
const INTERFACE_SPEC = `${SPEC}#446-agentinterface`;
const MIGRATION_GUIDE = "/guides/a2a-v0-3-to-v1/";

export const VALIDATOR_RULE_GROUPS = [
  { id: "structure", title: "Card structure" },
  { id: "legacy", title: "v0.3 fields" },
  { id: "identity", title: "Identity fields" },
  { id: "interfaces", title: "supportedInterfaces" },
  { id: "capabilities", title: "Capabilities and media types" },
  { id: "skills", title: "Skills" },
  { id: "links", title: "Provider and links" },
];

/**
 * @typedef {object} ValidatorRule
 * @property {string} id
 * @property {"error" | "warning"} severity
 * @property {string} group
 * @property {string} title
 * @property {string} field
 * @property {string} summary
 * @property {string} cause
 * @property {string} fix
 * @property {string} [before]
 * @property {string} after
 * @property {string} specUrl
 * @property {string} [guideUrl]
 */

/** @type {ValidatorRule[]} */
export const VALIDATOR_RULES = [
  {
    id: "card-not-object",
    severity: "error",
    group: "structure",
    title: "Agent Card root must be a JSON object",
    field: "$",
    summary: "The document is valid JSON, but its top level is an array, string, number, or null instead of an object.",
    cause: "The URL often returns a wrapper (for example a list of cards or an API envelope), an error string, or a JSON-encoded string of the card instead of the card itself.",
    fix: "Serve the Agent Card object itself at the discovery URL, usually /.well-known/agent-card.json, with Content-Type application/json.",
    before: `[
  { "name": "Weather Agent", "...": "..." }
]`,
    after: `{
  "name": "Weather Agent",
  "description": "Forecasts and alerts for any city.",
  "version": "1.0.0"
}`,
    specUrl: CARD_SPEC,
  },
  {
    id: "legacy-top-level-url",
    severity: "warning",
    group: "legacy",
    title: "Top-level url was removed in A2A v1.0",
    field: "url",
    summary: "The card still has the v0.3 top-level `url` field. In v1.0, endpoints are declared per interface.",
    cause: "The card was written for A2A v0.3, or a v1.0 card kept the old field for older clients.",
    fix: "Move the endpoint into supportedInterfaces[].url and give it a protocolBinding and protocolVersion. Keep the old field only if you deliberately serve v0.3 clients too.",
    before: `{
  "url": "https://agent.example.com/a2a",
  "preferredTransport": "JSONRPC"
}`,
    after: `{
  "supportedInterfaces": [
    {
      "url": "https://agent.example.com/a2a",
      "protocolBinding": "JSONRPC",
      "protocolVersion": "1.0"
    }
  ]
}`,
    specUrl: INTERFACE_SPEC,
    guideUrl: MIGRATION_GUIDE,
  },
  {
    id: "legacy-top-level-protocol-version",
    severity: "warning",
    group: "legacy",
    title: "Top-level protocolVersion was removed in A2A v1.0",
    field: "protocolVersion",
    summary: "The card declares one protocolVersion for the whole agent. In v1.0, each interface declares its own.",
    cause: "The card was migrated from v0.3 without moving the version onto the interfaces.",
    fix: "Delete the top-level field and set protocolVersion on every supportedInterfaces entry, for example \"1.0\".",
    before: `{
  "protocolVersion": "0.3.0"
}`,
    after: `{
  "supportedInterfaces": [
    { "url": "https://agent.example.com/a2a", "protocolBinding": "JSONRPC", "protocolVersion": "1.0" }
  ]
}`,
    specUrl: INTERFACE_SPEC,
    guideUrl: MIGRATION_GUIDE,
  },
  {
    id: "legacy-preferred-transport",
    severity: "warning",
    group: "legacy",
    title: "preferredTransport and additionalInterfaces were replaced",
    field: "preferredTransport",
    summary: "The card uses the v0.3 pair preferredTransport and additionalInterfaces to list transports.",
    cause: "v1.0 replaced both fields with one ordered supportedInterfaces list.",
    fix: "List every endpoint in supportedInterfaces. Put the preferred one first, because clients treat the first entry as the preferred transport.",
    before: `{
  "url": "https://agent.example.com/a2a",
  "preferredTransport": "JSONRPC",
  "additionalInterfaces": [
    { "url": "https://agent.example.com/rest", "transport": "HTTP+JSON" }
  ]
}`,
    after: `{
  "supportedInterfaces": [
    { "url": "https://agent.example.com/a2a", "protocolBinding": "JSONRPC", "protocolVersion": "1.0" },
    { "url": "https://agent.example.com/rest", "protocolBinding": "HTTP+JSON", "protocolVersion": "1.0" }
  ]
}`,
    specUrl: INTERFACE_SPEC,
    guideUrl: MIGRATION_GUIDE,
  },
  {
    id: "legacy-extended-card-flag",
    severity: "warning",
    group: "legacy",
    title: "supportsAuthenticatedExtendedCard moved to capabilities.extendedAgentCard",
    field: "supportsAuthenticatedExtendedCard",
    summary: "The card uses the v0.3 flag for an authenticated extended card.",
    cause: "In v1.0 the flag lives in the capabilities object and is named extendedAgentCard.",
    fix: "Remove the top-level flag and set capabilities.extendedAgentCard to true if authenticated clients can fetch a fuller card.",
    before: `{
  "supportsAuthenticatedExtendedCard": true
}`,
    after: `{
  "capabilities": { "extendedAgentCard": true }
}`,
    specUrl: CAPABILITIES_SPEC,
    guideUrl: MIGRATION_GUIDE,
  },
  {
    id: "name-required",
    severity: "error",
    group: "identity",
    title: "name is required",
    field: "name",
    summary: "The card has no name, or the name is empty.",
    cause: "Directories, client UIs, and orchestrating agents show the name to identify the agent, so A2A requires it.",
    fix: "Add a short, human-readable name as a non-empty string.",
    after: `{
  "name": "Release Notes Agent"
}`,
    specUrl: CARD_SPEC,
  },
  {
    id: "description-required",
    severity: "error",
    group: "identity",
    title: "description is required",
    field: "description",
    summary: "The card has no description, or the description is empty.",
    cause: "Client agents read the description to decide whether to delegate work to this agent.",
    fix: "Add one or two sentences that say what the agent does and for whom.",
    after: `{
  "description": "Summarizes public software releases and highlights breaking changes."
}`,
    specUrl: CARD_SPEC,
  },
  {
    id: "version-required",
    severity: "error",
    group: "identity",
    title: "version is required",
    field: "version",
    summary: "The card does not declare the agent's own version.",
    cause: "`version` is the version of your agent, not of the A2A protocol. It is required so clients can tell releases apart.",
    fix: "Add your agent's release version as a string, for example \"1.2.0\".",
    after: `{
  "version": "1.2.0"
}`,
    specUrl: CARD_SPEC,
  },
  {
    id: "interfaces-required",
    severity: "error",
    group: "interfaces",
    title: "supportedInterfaces is required",
    field: "supportedInterfaces",
    summary: "The card does not list any endpoint, so a v1.0 client cannot connect to the agent.",
    cause: "The field is missing or empty. Cards written for v0.3 declare the endpoint in the old top-level url field instead.",
    fix: "Add at least one interface with url, protocolBinding, and protocolVersion.",
    after: `{
  "supportedInterfaces": [
    {
      "url": "https://agent.example.com/a2a/v1",
      "protocolBinding": "JSONRPC",
      "protocolVersion": "1.0"
    }
  ]
}`,
    specUrl: INTERFACE_SPEC,
    guideUrl: MIGRATION_GUIDE,
  },
  {
    id: "interface-not-object",
    severity: "error",
    group: "interfaces",
    title: "Each supportedInterfaces entry must be an object",
    field: "supportedInterfaces[n]",
    summary: "An entry in supportedInterfaces is a string or another non-object value.",
    cause: "A common mistake is to list bare URLs instead of interface objects.",
    fix: "Replace each bare value with an object that has url, protocolBinding, and protocolVersion.",
    before: `{
  "supportedInterfaces": ["https://agent.example.com/a2a"]
}`,
    after: `{
  "supportedInterfaces": [
    { "url": "https://agent.example.com/a2a", "protocolBinding": "JSONRPC", "protocolVersion": "1.0" }
  ]
}`,
    specUrl: INTERFACE_SPEC,
  },
  {
    id: "interface-url-invalid",
    severity: "error",
    group: "interfaces",
    title: "Interface url must be an absolute URL",
    field: "supportedInterfaces[n].url",
    summary: "The interface URL is missing, relative, or not an HTTP(S) URL. A2A v1.0.0 describes an absolute HTTPS URL for every binding; for GRPC interfaces the validator also accepts the hostname:port address that later drafts describe.",
    cause: "Relative paths such as /a2a, placeholders, or URLs without a scheme cannot be resolved by a client that only has the card.",
    fix: "Use a full https:// URL. For GRPC, an https URL matches v1.0.0; a hostname:port address such as grpc.example.com:443 is also accepted.",
    before: `{ "url": "/a2a", "protocolBinding": "JSONRPC", "protocolVersion": "1.0" }`,
    after: `{ "url": "https://agent.example.com/a2a", "protocolBinding": "JSONRPC", "protocolVersion": "1.0" }`,
    specUrl: INTERFACE_SPEC,
  },
  {
    id: "interface-url-not-https",
    severity: "warning",
    group: "interfaces",
    title: "Production A2A endpoints should use HTTPS",
    field: "supportedInterfaces[n].url",
    summary: "The interface uses plain http:// on a public host.",
    cause: "A2A requires TLS in production because messages and credentials travel over this connection.",
    fix: "Serve the endpoint over HTTPS and update the URL. Plain HTTP is fine only for localhost during development.",
    before: `{ "url": "http://agent.example.com/a2a" }`,
    after: `{ "url": "https://agent.example.com/a2a" }`,
    specUrl: INTERFACE_SPEC,
  },
  {
    id: "interface-binding-required",
    severity: "error",
    group: "interfaces",
    title: "protocolBinding is required on each interface",
    field: "supportedInterfaces[n].protocolBinding",
    summary: "An interface does not say which protocol binding it speaks.",
    cause: "Without a binding, a client does not know whether to send JSON-RPC, gRPC, or HTTP+JSON requests.",
    fix: "Set protocolBinding to JSONRPC, GRPC, or HTTP+JSON.",
    after: `{ "url": "https://agent.example.com/a2a", "protocolBinding": "JSONRPC", "protocolVersion": "1.0" }`,
    specUrl: INTERFACE_SPEC,
  },
  {
    id: "interface-binding-noncore",
    severity: "warning",
    group: "interfaces",
    title: "Non-core protocolBinding",
    field: "supportedInterfaces[n].protocolBinding",
    summary: "The binding is not one of the three core v1.0 bindings: JSONRPC, GRPC, and HTTP+JSON.",
    cause: "Custom bindings are allowed, but most clients only implement the core ones. Spelling variants such as \"jsonrpc\", \"JSON-RPC\", \"REST\", or \"HTTP\" also land here.",
    fix: "Use the exact core value if you meant a core binding (values are case-sensitive). Otherwise also list a core interface so that standard clients can connect.",
    before: `{ "protocolBinding": "REST" }`,
    after: `{ "protocolBinding": "HTTP+JSON" }`,
    specUrl: INTERFACE_SPEC,
  },
  {
    id: "interface-version-required",
    severity: "error",
    group: "interfaces",
    title: "protocolVersion is required on each interface",
    field: "supportedInterfaces[n].protocolVersion",
    summary: "An interface does not say which A2A protocol version it implements.",
    cause: "In v1.0, the protocol version is declared per interface, so one agent can serve several versions side by side.",
    fix: "Add protocolVersion to every interface, for example \"1.0\".",
    after: `{ "url": "https://agent.example.com/a2a", "protocolBinding": "JSONRPC", "protocolVersion": "1.0" }`,
    specUrl: INTERFACE_SPEC,
  },
  {
    id: "capabilities-required",
    severity: "error",
    group: "capabilities",
    title: "capabilities object is required",
    field: "capabilities",
    summary: "The card has no capabilities object.",
    cause: "Clients read capabilities to know whether they can stream, register push notifications, or fetch an extended card.",
    fix: "Add a capabilities object. An empty object means no optional capabilities.",
    after: `{
  "capabilities": {
    "streaming": true,
    "pushNotifications": false
  }
}`,
    specUrl: CAPABILITIES_SPEC,
  },
  {
    id: "capability-not-boolean",
    severity: "error",
    group: "capabilities",
    title: "Capability flags must be booleans",
    field: "capabilities.<flag>",
    summary: "streaming, pushNotifications, or extendedAgentCard has a value that is not true or false.",
    cause: "Values such as \"true\", \"yes\", 1, or an object are not booleans, so strict clients reject or misread the card.",
    fix: "Use the JSON literals true or false without quotes.",
    before: `{ "capabilities": { "streaming": "true" } }`,
    after: `{ "capabilities": { "streaming": true } }`,
    specUrl: CAPABILITIES_SPEC,
  },
  {
    id: "media-modes-required",
    severity: "error",
    group: "capabilities",
    title: "defaultInputModes and defaultOutputModes are required",
    field: "defaultInputModes / defaultOutputModes",
    summary: "The card does not list the media types the agent accepts or returns by default.",
    cause: "Clients use these lists to decide what kind of content they can send and expect back.",
    fix: "List at least one MIME media type in each field.",
    after: `{
  "defaultInputModes": ["text/plain", "application/json"],
  "defaultOutputModes": ["text/plain"]
}`,
    specUrl: CARD_SPEC,
  },
  {
    id: "media-type-empty",
    severity: "error",
    group: "capabilities",
    title: "Media types must be non-empty strings",
    field: "defaultInputModes[n] / defaultOutputModes[n]",
    summary: "A media-type list contains an empty string or a non-string value.",
    cause: "Generated cards sometimes leave blank placeholders or nested objects in these arrays.",
    fix: "Remove empty entries and write each media type as a string.",
    before: `{ "defaultOutputModes": ["text/plain", ""] }`,
    after: `{ "defaultOutputModes": ["text/plain"] }`,
    specUrl: CARD_SPEC,
  },
  {
    id: "media-type-nonstandard",
    severity: "warning",
    group: "capabilities",
    title: "Media type does not look like a MIME type",
    field: "defaultInputModes[n] / defaultOutputModes[n]",
    summary: "A listed mode is a word such as \"text\", \"json\", or \"image\" instead of a type/subtype MIME value.",
    cause: "v0.3-era examples used short words. v1.0 expects MIME media types.",
    fix: "Replace short words with full media types such as text/plain, application/json, or image/png.",
    before: `{ "defaultInputModes": ["text", "json"] }`,
    after: `{ "defaultInputModes": ["text/plain", "application/json"] }`,
    specUrl: CARD_SPEC,
  },
  {
    id: "skills-required",
    severity: "error",
    group: "skills",
    title: "skills must declare at least one skill",
    field: "skills",
    summary: "The card has no skills, so clients cannot tell what the agent can do.",
    cause: "Skills are how an agent advertises concrete tasks. Orchestrators match user requests against them.",
    fix: "Add at least one skill with id, name, description, and tags.",
    after: `{
  "skills": [
    {
      "id": "summarize-release",
      "name": "Summarize a release",
      "description": "Summarizes a GitHub release and lists breaking changes.",
      "tags": ["github", "release-notes"]
    }
  ]
}`,
    specUrl: SKILL_SPEC,
  },
  {
    id: "skill-not-object",
    severity: "error",
    group: "skills",
    title: "Each skill must be an object",
    field: "skills[n]",
    summary: "A skills entry is a string or another non-object value.",
    cause: "Listing skill names as strings is a common shortcut, but A2A needs structured skill objects.",
    fix: "Turn each entry into an object with id, name, description, and tags.",
    before: `{ "skills": ["summarize"] }`,
    after: `{ "skills": [{ "id": "summarize", "name": "Summarize", "description": "Summarizes text.", "tags": ["text"] }] }`,
    specUrl: SKILL_SPEC,
  },
  {
    id: "skill-id-required",
    severity: "error",
    group: "skills",
    title: "Skill id is required",
    field: "skills[n].id",
    summary: "A skill has no id.",
    cause: "The id identifies the skill across card versions and in logs, so it must be present and stable.",
    fix: "Give each skill a short, stable identifier such as \"summarize-release\".",
    after: `{ "id": "summarize-release" }`,
    specUrl: SKILL_SPEC,
  },
  {
    id: "skill-id-duplicate",
    severity: "error",
    group: "skills",
    title: "Skill ids must be unique",
    field: "skills[n].id",
    summary: "Two skills in the same card share an id.",
    cause: "Copy-pasted skill blocks often keep the original id.",
    fix: "Rename one of the skills so every id in the card is unique.",
    before: `[{ "id": "search" }, { "id": "search" }]`,
    after: `[{ "id": "search-web" }, { "id": "search-docs" }]`,
    specUrl: SKILL_SPEC,
  },
  {
    id: "skill-name-required",
    severity: "error",
    group: "skills",
    title: "Skill name is required",
    field: "skills[n].name",
    summary: "A skill has no human-readable name.",
    cause: "Client UIs and directories show the skill name to people.",
    fix: "Add a short name for each skill.",
    after: `{ "name": "Summarize a release" }`,
    specUrl: SKILL_SPEC,
  },
  {
    id: "skill-description-required",
    severity: "error",
    group: "skills",
    title: "Skill description is required",
    field: "skills[n].description",
    summary: "A skill has no description.",
    cause: "Client agents read skill descriptions to decide which agent and skill fits a request.",
    fix: "Describe what the skill does, its inputs, and its output in a sentence or two.",
    after: `{ "description": "Summarizes a GitHub release and lists breaking changes." }`,
    specUrl: SKILL_SPEC,
  },
  {
    id: "skill-tags-required",
    severity: "error",
    group: "skills",
    title: "Skill tags must contain at least one keyword",
    field: "skills[n].tags",
    summary: "A skill has no tags, an empty tags list, or tags that are not non-empty strings.",
    cause: "Tags are required keywords that help discovery and matching.",
    fix: "Add one or more short keyword strings.",
    before: `{ "tags": [] }`,
    after: `{ "tags": ["github", "release-notes"] }`,
    specUrl: SKILL_SPEC,
  },
  {
    id: "provider-invalid",
    severity: "error",
    group: "links",
    title: "provider needs organization and url",
    field: "provider",
    summary: "The optional provider object is present but lacks organization or a valid HTTP(S) url.",
    cause: "If you include provider, A2A requires both fields so clients can show who runs the agent.",
    fix: "Fill in both fields, or remove the provider object.",
    before: `{ "provider": { "name": "Example Inc." } }`,
    after: `{ "provider": { "organization": "Example Inc.", "url": "https://example.com" } }`,
    specUrl: PROVIDER_SPEC,
  },
  {
    id: "documentation-url-invalid",
    severity: "error",
    group: "links",
    title: "documentationUrl must be an HTTP(S) URL",
    field: "documentationUrl",
    summary: "documentationUrl is present but is not an absolute http or https URL.",
    cause: "Relative paths, empty strings, and placeholders cannot be opened from a directory or client.",
    fix: "Use the full https:// URL of your documentation, or remove the field.",
    before: `{ "documentationUrl": "/docs" }`,
    after: `{ "documentationUrl": "https://example.com/docs" }`,
    specUrl: CARD_SPEC,
  },
  {
    id: "icon-url-invalid",
    severity: "error",
    group: "links",
    title: "iconUrl must be an HTTP(S) URL",
    field: "iconUrl",
    summary: "iconUrl is present but is not an absolute http or https URL.",
    cause: "Relative paths and data URLs are not resolvable by every client.",
    fix: "Point to a hosted image with a full https:// URL, or remove the field.",
    before: `{ "iconUrl": "icon.png" }`,
    after: `{ "iconUrl": "https://example.com/icon.png" }`,
    specUrl: CARD_SPEC,
  },
];

const RULES_BY_ID = new Map(VALIDATOR_RULES.map((rule) => [rule.id, rule]));

/** @param {string | undefined} id */
export function getValidatorRule(id) {
  return id ? RULES_BY_ID.get(id) : undefined;
}

/** @param {string | undefined} id */
export function validatorRulePath(id) {
  return id && RULES_BY_ID.has(id) ? `/validator/rules/${id}/` : null;
}
