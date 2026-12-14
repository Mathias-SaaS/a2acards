export interface ConnectSnippet {
  id: "discovery" | "curl" | "typescript" | "python";
  label: string;
  language: "bash" | "typescript" | "python";
  code: string;
}

export interface DeclaredInterface {
  url: string | null;
  protocolBinding: string | null;
  protocolVersion: string | null;
  tenant: string | null;
}

export interface PickedInterface extends DeclaredInterface {
  url: string;
  protocolBinding: string;
  protocolVersion: string;
  family: "1.0" | "0.3";
}

export interface AuthHeader {
  name: string;
  value: string;
  envVar: string;
}

export interface ResolvedAuth {
  status: "none" | "headers" | "unsupported" | "unspecified";
  headers: AuthHeader[];
}

export type ConnectReason = "mcp" | "no_interface" | "auth_unsupported" | "credentials_need_https" | null;

export interface ConnectResult {
  snippets: ConnectSnippet[];
  iface: PickedInterface | null;
  auth: ResolvedAuth | null;
  reason: ConnectReason;
}

export declare function shellQuote(value: unknown): string;
export declare function declaredInterfaces(card: unknown): DeclaredInterface[];
export declare function pickHttpInterface(card: unknown): PickedInterface | null;
export declare function resolveAuth(card: unknown): ResolvedAuth;
export declare function endpointUrl(base: string, suffix: string): string;
export declare function buildConnectSnippets(input: { card: unknown; cardUrl: string; mcpUrl?: string }): ConnectResult;
export declare function connectNotice(result: ConnectResult): string;
