export interface ValidatorRuleGroup {
  id: string;
  title: string;
}

export interface ValidatorRule {
  id: string;
  severity: "error" | "warning";
  group: string;
  title: string;
  field: string;
  summary: string;
  cause: string;
  fix: string;
  before?: string;
  after: string;
  specUrl: string;
  guideUrl?: string;
}

export declare const VALIDATOR_RULE_GROUPS: readonly ValidatorRuleGroup[];
export declare const VALIDATOR_RULES: readonly ValidatorRule[];
export declare function getValidatorRule(id: string | undefined): ValidatorRule | undefined;
export declare function validatorRulePath(id: string | undefined): string | null;
