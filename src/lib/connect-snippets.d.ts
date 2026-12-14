import type { AgentCard, NormalizedInterface } from "./a2a-schema";

export interface ConnectSnippet {
  id: "discovery" | "curl" | "typescript" | "python";
  label: string;
  language: "bash" | "typescript" | "python";
  code: string;
}

export interface AuthHeaderHint {
  name: string | null;
  value?: string;
  envVar?: string;
}

export declare function shellQuote(value: unknown): string;
export declare function describeAuthHeader(card: unknown): AuthHeaderHint | null;
export declare function pickHttpInterface(card: unknown): NormalizedInterface | null;
export declare function buildConnectSnippets(input: {
  card: AgentCard | unknown;
  cardUrl: string;
  mcpUrl?: string;
}): {
  snippets: ConnectSnippet[];
  iface: NormalizedInterface | null;
  auth: AuthHeaderHint | null;
};
