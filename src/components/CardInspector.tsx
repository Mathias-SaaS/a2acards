import { useEffect, useState } from "react";
import {
  Bell,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  Loader2,
  Radio,
  Signature,
  X,
} from "lucide-react";
import { extractInterfaces } from "../lib/a2a-schema";
import type { RegistryEntry, RegistrySummaryItem } from "../lib/a2a-schema";
import { buildConnectSnippets, connectNotice } from "../lib/connect-snippets.js";
import { buildListingTrust, safeHttpUrl } from "../lib/listing-trust.js";
import { formatUptimePercent } from "../lib/uptime.js";
import { bindingBadgeClass } from "../lib/ui-helpers";

interface CardInspectorProps {
  summary: RegistrySummaryItem;
  onClose: () => void;
  onOpenInValidator: (jsonText: string) => void;
}

const discoveryLabels = {
  reachable: "Fetch succeeded",
  unreachable: "Fetch failed",
  not_checked: "Not checked",
};

const schemaLabels = {
  valid: "Passes v1.0 schema checks",
  invalid: "Does not pass v1.0 schema checks",
  not_applicable: "Not applicable for MCP listings",
};

export function CardInspector({ summary, onClose, onOpenInValidator }: CardInspectorProps) {
  const [entry, setEntry] = useState<RegistryEntry | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [view, setView] = useState<"overview" | "json">("overview");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [snippetId, setSnippetId] = useState<string>("curl");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    fetch(`/registry/cards/${encodeURIComponent(summary.slug)}.json`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<RegistryEntry>;
      })
      .then((data) => {
        if (!cancelled) {
          setEntry(data);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : "Failed to load card JSON");
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [summary.slug]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const card = entry?.card;
  const mcpUrl = entry ? entry.mcpUrl : summary.mcpUrl;
  const cardUrl = entry?.cardUrl ?? summary.cardUrl;
  const v1Valid = entry?.v1Valid ?? summary.v1Valid;
  const discoveryLatency = (entry ? entry.health : summary.health)?.latencyMs;
  const interfaces = mcpUrl
    ? [{ url: mcpUrl, protocolBinding: "Streamable HTTP", protocolVersion: undefined }]
    : card ? extractInterfaces(card as unknown as Record<string, unknown>) : [];
  const trust = entry ? entry.trust ?? buildListingTrust({ ...entry, v1Valid }) : summary.trust;
  const discoveryCheckedAt = trust?.discovery.checkedAt;
  const uptime = entry ? entry.uptime : summary.uptime;
  const isCrawled = (entry?.source ?? summary.source) === "crawled";
  const repoUrl = safeHttpUrl(entry ? entry.repoUrl : summary.repoUrl);
  const formattedCardJson = card ? JSON.stringify(card, null, 2) : "";
  const slugPath = encodeURIComponent(summary.slug);
  const permalink = `https://a2acards.com/cards/${slugPath}/`;
  const badgeLabel = mcpUrl ? "MCP only" : "A2A Agent Card";
  const badgeMd = `[![${badgeLabel}](https://a2acards.com/badges/${slugPath}.svg)](${permalink})`;

  async function copyText(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Ignore clipboard failures
    }
  }

  function downloadJson() {
    if (!formattedCardJson) return;
    const blob = new Blob([formattedCardJson + "\n"], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${summary.slug}.agent-card.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  const securitySchemes = card?.securitySchemes;
  const securityEntries = !mcpUrl && securitySchemes &&
    typeof securitySchemes === "object" && !Array.isArray(securitySchemes)
    ? Object.entries(securitySchemes)
    : [];
  const authenticationNote = mcpUrl
    ? "MCP authentication requirements are unknown."
    : securityEntries.length > 0
      ? "Declared by the publisher in the Agent Card."
      : "No A2A authentication schemes declared. Endpoint requirements are unknown.";
  const hasSignatureData = Array.isArray(card?.signatures) && card.signatures.length > 0;
  const skills = Array.isArray(card?.skills) ? card.skills : [];
  const connect = card ? buildConnectSnippets({ card, cardUrl, mcpUrl }) : null;
  const activeSnippet =
    connect?.snippets.find((snippet) => snippet.id === snippetId) ?? connect?.snippets[0] ?? null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#111418]/35 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label={summary.name}
      onClick={onClose}
    >
      <aside
        className="flex h-full w-full max-w-2xl flex-col border-l border-[#E2E6EC] bg-white shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#E2E6EC] px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex h-5 items-center rounded border px-1.5 font-mono text-[11px] font-medium ${
                  v1Valid && !mcpUrl
                    ? "border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]"
                    : "border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]"
                }`}
              >
                {mcpUrl ? "MCP only" : v1Valid ? "A2A v1.0 Valid" : entry?.specVersion ?? summary.specVersion}
              </span>
              <span className="rounded bg-[#F1F3F6] px-1.5 py-0.5 text-[11px] font-medium text-[#4F5866]">
                {summary.category}
              </span>
              <span className="font-mono text-[11px] text-[#6B7482]">v{summary.version}</span>
              {trust?.discovery.status === "reachable" && discoveryLatency !== undefined && (
                <span className="font-mono text-[11px] text-[#0A7C59]">
                  Discovery fetch {discoveryLatency} ms
                </span>
              )}
            </div>
            <h2 className="mt-1.5 text-[18px] font-semibold text-[#111418]">{summary.name}</h2>
            <p className="mt-0.5 text-[13px] text-[#6B7482]">
              {summary.organization}
              {" · "}
              <a
                href={`/cards/${slugPath}/`}
                className="text-[#0A7C59] hover:underline"
              >
                Permalink
              </a>
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              disabled={!formattedCardJson || Boolean(mcpUrl)}
              onClick={() => formattedCardJson && onOpenInValidator(formattedCardJson)}
              title="Open in A2A Validator"
              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#E2E6EC] text-[#4F5866] hover:border-[#98A2B3] hover:text-[#111418] disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              disabled={!formattedCardJson}
              onClick={downloadJson}
              title="Download agent-card.json"
              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#E2E6EC] text-[#4F5866] hover:border-[#98A2B3] hover:text-[#111418] disabled:opacity-50"
            >
              <Download className="h-4 w-4" />
            </button>
            {repoUrl && (
              <a
                href={repoUrl}
                target="_blank"
                rel="noreferrer"
                title="Open repository"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#E2E6EC] text-[#4F5866] hover:border-[#98A2B3] hover:text-[#111418]"
              >
                <ExternalLink className="h-4 w-4" />
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              title="Close inspector"
              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#E2E6EC] text-[#4F5866] hover:border-[#98A2B3] hover:text-[#111418]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between border-b border-[#E2E6EC] bg-[#F7F8FA] px-5 py-2">
          <div className="inline-flex rounded-md border border-[#E2E6EC] bg-white p-0.5">
            <button
              type="button"
              onClick={() => setView("overview")}
              className={`h-7 rounded px-3 text-[12px] font-medium transition-colors ${
                view === "overview"
                  ? "bg-[#111418] text-white"
                  : "text-[#4F5866] hover:text-[#111418]"
              }`}
            >
              Overview
            </button>
            <button
              type="button"
              onClick={() => setView("json")}
              className={`h-7 rounded px-3 font-mono text-[12px] font-medium transition-colors ${
                view === "json"
                  ? "bg-[#111418] text-white"
                  : "text-[#4F5866] hover:text-[#111418]"
              }`}
            >
              agent-card.json
            </button>
          </div>

          <button
            type="button"
            disabled={!formattedCardJson}
            onClick={() => formattedCardJson && copyText("json", formattedCardJson)}
            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-[#E2E6EC] bg-white px-2.5 text-[12px] font-medium text-[#111418] hover:border-[#98A2B3] disabled:opacity-50"
          >
            {copiedKey === "json" ? (
              <>
                <Check className="h-3.5 w-3.5 text-[#0A7C59]" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 text-[#6B7482]" />
                <span>Copy JSON</span>
              </>
            )}
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-16 text-[13px] text-[#6B7482]">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Loading Agent Card manifest...</span>
            </div>
          ) : loadError || !card ? (
            <div className="p-5 text-[13px] text-[#B91C1C]">
              Failed to load full manifest ({loadError || "unknown error"}).
            </div>
          ) : view === "json" ? (
            <div className="p-5">
              <pre className="overflow-x-auto rounded-lg border border-[#E2E6EC] bg-[#F7F8FA] p-4 font-mono text-[12px] leading-relaxed text-[#111418]">
                {formattedCardJson}
              </pre>
            </div>
          ) : (
            <div className="divide-y divide-[#E2E6EC]">
              <section className="space-y-4 px-5 py-4">
                <p className="text-[14px] leading-relaxed text-[#2C333F]">{card.description}</p>

                <div className="space-y-2">
                  <div className="text-[11px] font-semibold uppercase text-[#6B7482]">
                    Discovery document URL
                  </div>
                  <div className="flex items-center justify-between gap-2 rounded-md border border-[#E2E6EC] bg-[#F7F8FA] px-3 py-2">
                    <code dir="ltr" className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap text-[12px] text-[#111418]">
                      {cardUrl}
                    </code>
                    <button
                      type="button"
                      onClick={() => copyText("cardUrl", cardUrl)}
                      title="Copy discovery URL"
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded border border-[#E2E6EC] bg-white text-[#4F5866] hover:text-[#111418]"
                    >
                      {copiedKey === "cardUrl" ? (
                        <Check className="h-3.5 w-3.5 text-[#0A7C59]" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              </section>

              <section className="space-y-2.5 px-5 py-4">
                {trust && (
                  <div className="space-y-3 rounded-md border border-[#E2E6EC] bg-[#F7F8FA] px-3 py-3 text-[12px] text-[#4F5866]">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h3 className="text-[13px] font-semibold text-[#111418]">Before connecting</h3>
                      <a
                        href={trust.reportUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-[#0A7C59] underline underline-offset-2"
                      >
                        Report this listing <ExternalLink aria-hidden="true" className="h-3 w-3" />
                      </a>
                    </div>
                    <p className="leading-relaxed">
                      {trust.listing === "community"
                        ? "Your client can send prompts, files, or credentials to these third-party endpoints."
                        : "Your client sends request data to the listed endpoints."}{" "}
                      Discovery and schema checks cover the listing document only.
                    </p>
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
                      <div>
                        <dt>Listing</dt>
                        <dd className="font-medium text-[#111418]">
                          {trust.listing === "first_party" ? "First-party listing" : "Community listing"}
                        </dd>
                      </div>
                      <div>
                        <dt>Discovery check</dt>
                        <dd className="font-medium text-[#111418]">
                          {discoveryLabels[trust.discovery.status]}
                          {discoveryCheckedAt && (
                            <>
                              {" · "}
                              <time dateTime={discoveryCheckedAt}>
                                {new Date(discoveryCheckedAt).toLocaleString("en", {
                                  dateStyle: "medium",
                                  timeStyle: "short",
                                  timeZone: "UTC",
                                })} UTC
                              </time>
                            </>
                          )}
                        </dd>
                      </div>
                      {isCrawled && (
                        <div className="col-span-2">
                          <dt>Uptime, last 30 days</dt>
                          <dd className="font-medium text-[#111418]">
                            {!uptime
                              ? "Not tracked yet"
                              : uptime.percent === null
                                ? `Not enough data yet (${uptime.checks} daily ${uptime.checks === 1 ? "check" : "checks"})`
                                : `${formatUptimePercent(uptime.percent)} (fetched on ${uptime.reachable} of ${uptime.checks} daily checks)`}
                            {" · "}
                            <a href={`/cards/${slugPath}/#uptime`} className="text-[#0A7C59] hover:underline">
                              Day by day
                            </a>
                          </dd>
                        </div>
                      )}
                      <div>
                        <dt>A2A v1.0 schema</dt>
                        <dd className="font-medium text-[#111418]">{schemaLabels[trust.a2aSchema]}</dd>
                      </div>
                      <div>
                        <dt>Endpoint ownership</dt>
                        <dd className="font-medium text-[#111418]">Not verified</dd>
                      </div>
                      <div className="col-span-2">
                        <dt>Endpoint hosts</dt>
                        <dd className="font-medium text-[#111418]">
                          {trust.endpointHosts.length ? (
                            <ul className="mt-0.5 flex flex-wrap gap-1.5">
                              {trust.endpointHosts.map((host) => (
                                <li key={host} className="min-w-0">
                                  <code className="break-all rounded bg-white px-1.5 py-0.5" dir="ltr">{host}</code>
                                </li>
                              ))}
                            </ul>
                          ) : "Unavailable"}
                        </dd>
                      </div>
                      <div className="col-span-2">
                        <dt>Authentication</dt>
                        <dd className="mt-0.5 font-medium text-[#111418]">
                          {authenticationNote}
                          {securityEntries.length > 0 && (
                            <ul className="mt-1.5 flex flex-wrap gap-1.5">
                              {securityEntries.map(([name, spec]) => {
                                const schemeKey = spec && typeof spec === "object" && Object.keys(spec)[0];
                                return (
                                  <li
                                    key={name}
                                    className="inline-flex min-w-0 items-center gap-1.5 rounded border border-[#E2E6EC] bg-white px-2 py-1 font-mono text-[11px] text-[#4F5866]"
                                  >
                                    <KeyRound aria-hidden="true" className="h-3 w-3 shrink-0" />
                                    <span className="break-all">{name}{schemeKey && ` (${schemeKey.replace("SecurityScheme", "")})`}</span>
                                  </li>
                                );
                              })}
                            </ul>
                          )}
                        </dd>
                      </div>
                    </dl>
                  </div>
                )}
                <div className="text-[11px] font-semibold uppercase text-[#6B7482]">
                  {mcpUrl ? "MCP Endpoint" : "Advertised Interfaces"}
                </div>
                <div className="overflow-x-auto rounded-md border border-[#E2E6EC]">
                  <table className="w-full border-collapse text-left text-[12px]">
                    <thead className="border-b border-[#E2E6EC] bg-[#F7F8FA] text-[#6B7482]">
                      <tr>
                        <th className="px-3 py-2 font-medium">#</th>
                        <th className="px-3 py-2 font-medium">{mcpUrl ? "Transport" : "Binding"}</th>
                        {!mcpUrl && <th className="px-3 py-2 font-medium">Protocol</th>}
                        <th className="px-3 py-2 font-medium">Endpoint URL</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EEF0F4]">
                      {interfaces.map((iface, idx) => (
                        <tr key={`${iface.protocolBinding}-${iface.url}-${idx}`}>
                          <td className="px-3 py-2 font-mono text-[#6B7482]">{idx + 1}</td>
                          <td className="px-3 py-2">
                            <span
                              className={`inline-flex h-5 items-center rounded border px-1.5 font-mono text-[11px] font-medium ${bindingBadgeClass(
                                iface.protocolBinding
                              )}`}
                            >
                              {iface.protocolBinding}
                            </span>
                          </td>
                          {!mcpUrl && (
                            <td className="px-3 py-2 font-mono text-[#111418]">
                              {iface.protocolVersion}
                            </td>
                          )}
                          <td dir="ltr" className="px-3 py-2 font-mono text-[#4F5866] break-all">
                            {iface.url}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              {!mcpUrl && <section className="px-5 py-4">
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold uppercase text-[#6B7482]">
                    Declared A2A Capabilities
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[12px] ${
                        summary.streaming
                          ? "border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]"
                          : "border-[#E2E6EC] bg-[#F7F8FA] text-[#6B7482]"
                      }`}
                    >
                      <Radio className="h-3.5 w-3.5" />
                      Streaming: {summary.streaming ? "Yes" : "No"}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[12px] ${
                        summary.pushNotifications
                          ? "border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8]"
                          : "border-[#E2E6EC] bg-[#F7F8FA] text-[#6B7482]"
                      }`}
                    >
                      <Bell className="h-3.5 w-3.5" />
                      Push: {summary.pushNotifications ? "Yes" : "No"}
                    </span>
                    {hasSignatureData && (
                      <span className="inline-flex items-center gap-1 rounded border border-[#E2E6EC] bg-[#F7F8FA] px-2 py-1 text-[12px] text-[#6B7482]">
                        <Signature className="h-3.5 w-3.5" />
                        Agent Card signature data present
                      </span>
                    )}
                  </div>
                </div>
              </section>}

              {connect && activeSnippet && (
                <section className="space-y-2.5 px-5 py-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[11px] font-semibold uppercase text-[#6B7482]">
                      Connect
                    </div>
                    <div className="flex items-center gap-2">
                      {activeSnippet.id !== "discovery" && (
                        <span className="text-[11px] text-[#9A6700]">Unverified endpoint</span>
                      )}
                      <button
                        type="button"
                        onClick={() => copyText(`snippet-${activeSnippet.id}`, activeSnippet.code)}
                        className="inline-flex h-7 items-center gap-1 rounded border border-[#E2E6EC] bg-white px-2 text-[11px] font-medium text-[#111418] hover:border-[#98A2B3]"
                      >
                        {copiedKey === `snippet-${activeSnippet.id}` ? (
                          <Check className="h-3 w-3 text-[#0A7C59]" />
                        ) : (
                          <Copy className="h-3 w-3 text-[#6B7482]" />
                        )}
                        <span>{copiedKey === `snippet-${activeSnippet.id}` ? "Copied" : "Copy"}</span>
                      </button>
                    </div>
                  </div>
                  <p className="text-[12px] text-[#6B7482]">{connectNotice(connect)}</p>
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label="Connection examples">
                    {connect.snippets.map((snippet) => (
                      <button
                        key={snippet.id}
                        type="button"
                        aria-pressed={snippet.id === activeSnippet.id}
                        onClick={() => setSnippetId(snippet.id)}
                        className={`inline-flex h-7 items-center rounded border px-2 text-[11px] font-medium ${
                          snippet.id === activeSnippet.id
                            ? "border-[#111418] bg-[#111418] text-white"
                            : "border-[#E2E6EC] bg-white text-[#4F5866] hover:border-[#98A2B3]"
                        }`}
                      >
                        {snippet.label}
                      </button>
                    ))}
                  </div>
                  <pre
                    tabIndex={0}
                    aria-label={`${activeSnippet.label} example`}
                    className="max-h-[320px] overflow-auto rounded-md border border-[#E2E6EC] bg-[#F7F8FA] p-3 font-mono text-[11px] leading-relaxed text-[#111418]"
                  >
                    {activeSnippet.code}
                  </pre>
                </section>
              )}

              <section className="space-y-2.5 px-5 py-4">
                <div className="flex items-center justify-between">
                  <div className="text-[11px] font-semibold uppercase text-[#6B7482]">
                    README Status Badge
                  </div>
                  <button
                    type="button"
                    onClick={() => copyText("badge", badgeMd)}
                    className="inline-flex h-7 items-center gap-1 rounded border border-[#E2E6EC] bg-white px-2 text-[11px] font-medium text-[#111418] hover:border-[#98A2B3]"
                  >
                    {copiedKey === "badge" ? (
                      <Check className="h-3 w-3 text-[#0A7C59]" />
                    ) : (
                      <Copy className="h-3 w-3 text-[#6B7482]" />
                    )}
                    <span>{copiedKey === "badge" ? "Copied Markdown" : "Copy Markdown"}</span>
                  </button>
                </div>
                <img
                  src={`/badges/${slugPath}.svg`}
                  alt={`${summary.name} ${mcpUrl ? "MCP only" : "A2A Card"} badge`}
                  height={20}
                />
              </section>

              <section className="space-y-3 px-5 py-4">
                <div className="flex items-center justify-between">
                  <div className="text-[11px] font-semibold uppercase text-[#6B7482]">
                    Declared Skills ({skills.length})
                  </div>
                  <span className="font-mono text-[11px] text-[#6B7482]">
                    Updated {summary.updatedAt}
                  </span>
                </div>

                {skills.length === 0 ? (
                  <p className="text-[13px] text-[#6B7482]">No skills declared.</p>
                ) : (
                  <div className="divide-y divide-[#EEF0F4] rounded-md border border-[#E2E6EC]">
                    {skills.map((skill, idx) => (
                      <div key={skill.id || idx} className="space-y-2 p-3.5">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <span className="text-[14px] font-semibold text-[#111418]">
                            {skill.name || skill.id}
                          </span>
                          {skill.id && (
                            <code className="rounded bg-[#F1F3F6] px-1.5 py-0.5 text-[11px] text-[#4F5866]">
                              {skill.id}
                            </code>
                          )}
                        </div>
                        <p className="text-[13px] leading-relaxed text-[#4F5866]">
                          {skill.description}
                        </p>
                        {Array.isArray(skill.tags) && skill.tags.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {skill.tags.slice(0, 8).map((tag) => (
                              <span
                                key={tag}
                                className="rounded bg-[#F7F8FA] px-1.5 py-0.5 font-mono text-[11px] text-[#4F5866]"
                              >
                                #{tag}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
