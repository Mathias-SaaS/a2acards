import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { isGrpcHostPort, parseGrpcTarget, validateAgentCard } from "../src/lib/a2a-validator.js";
import { getValidatorRule, VALIDATOR_RULE_GROUPS, VALIDATOR_RULES, validatorRulePath } from "../src/lib/validator-rules.js";

const baseCard = {
  name: "Rule Test Agent",
  description: "Exercises validator rules.",
  version: "1.0.0",
  supportedInterfaces: [{ url: "https://agent.example.com/a2a", protocolBinding: "JSONRPC", protocolVersion: "1.0" }],
  capabilities: {},
  defaultInputModes: ["text/plain"],
  defaultOutputModes: ["text/plain"],
  skills: [{ id: "a", name: "A", description: "Does A.", tags: ["a"] }],
};

test("rule catalog ids are unique and grouped", () => {
  const ids = VALIDATOR_RULES.map((rule) => rule.id);
  assert.equal(new Set(ids).size, ids.length);
  const groups = new Set(VALIDATOR_RULE_GROUPS.map((group) => group.id));
  for (const rule of VALIDATOR_RULES) {
    assert.match(rule.id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    assert.ok(groups.has(rule.group), `${rule.id} has unknown group`);
    assert.ok(rule.title && rule.summary && rule.cause && rule.fix && rule.after, `${rule.id} is incomplete`);
    assert.match(rule.specUrl, /^https:\/\/a2a-protocol\.org\//);
    assert.equal(validatorRulePath(rule.id), `/validator/rules/${rule.id}/`);
  }
  assert.equal(validatorRulePath("not-a-rule"), null);
});

test("every rule the validator emits is documented with a matching severity", () => {
  const emitted = new Set();
  const broken = {
    url: "https://agent.example.com",
    protocolVersion: "0.3.0",
    preferredTransport: "JSONRPC",
    supportsAuthenticatedExtendedCard: true,
    supportedInterfaces: [
      "https://agent.example.com",
      { url: "/a2a" },
      { url: "http://agent.example.com/a2a", protocolBinding: "REST", protocolVersion: "1.0" },
    ],
    capabilities: { streaming: "true" },
    defaultInputModes: ["", "text"],
    skills: ["x", { id: "dup", tags: [] }, { id: "dup", name: "Dup", description: "Dup", tags: ["d"] }],
    provider: { name: "Example" },
    documentationUrl: "/docs",
    iconUrl: "icon.png",
  };
  for (const input of [broken, [], {}, { ...baseCard, supportedInterfaces: [] }, { ...baseCard, skills: [{}] }]) {
    const result = validateAgentCard(input);
    for (const issue of [...result.errors, ...result.warnings]) {
      const rule = getValidatorRule(issue.rule);
      assert.ok(rule, `undocumented rule for: ${issue.message}`);
      assert.equal(rule.severity, issue.severity, `${issue.rule} severity`);
      emitted.add(issue.rule);
    }
  }
  const missing = VALIDATOR_RULES.map((rule) => rule.id).filter((id) => !emitted.has(id));
  assert.deepEqual(missing, [], "every documented rule should be reachable");
});

test("gRPC interfaces may use a hostname:port address", () => {
  assert.equal(isGrpcHostPort("grpc.example.com:443"), true);
  assert.equal(isGrpcHostPort("dns:///grpc.example.com:443"), true);
  assert.equal(isGrpcHostPort("[::1]:50051"), true);
  assert.equal(isGrpcHostPort("grpc.example.com"), false);
  assert.equal(isGrpcHostPort("grpc.example.com:70000"), false);
  assert.equal(isGrpcHostPort("[2001:db8::1]:443"), true);
  for (const malformed of ["[::::]:443", "[1:2:3:4:5:6:7:8:9]:443", "[12345::1]:443", "[:]:443", "[1.2.3]:443", "[]:443"]) {
    assert.equal(isGrpcHostPort(malformed), false, malformed);
  }
  assert.deepEqual(parseGrpcTarget("dns:///GRPC.Example.com:443"), { host: "grpc.example.com", port: 443 });
  assert.deepEqual(parseGrpcTarget("[::1]:50051"), { host: "[::1]", port: 50051 });

  const grpcCard = {
    ...baseCard,
    supportedInterfaces: [{ url: "grpc.example.com:443", protocolBinding: "GRPC", protocolVersion: "1.0" }],
  };
  assert.equal(validateAgentCard(grpcCard).valid, true);

  const jsonRpcCard = {
    ...baseCard,
    supportedInterfaces: [{ url: "grpc.example.com:443", protocolBinding: "JSONRPC", protocolVersion: "1.0" }],
  };
  const result = validateAgentCard(jsonRpcCard);
  assert.equal(result.valid, false);
  assert.equal(result.errors[0].rule, "interface-url-invalid");
});

test("the validator source tags every Agent Card issue with a rule", () => {
  const source = fs.readFileSync(path.resolve(import.meta.dirname, "..", "src", "lib", "a2a-validator.js"), "utf8");
  const body = source.slice(source.indexOf("export function validateAgentCard"), source.indexOf("export function isRecognizableAgentCard"));
  const pushes = body.match(/issues\.push\(\{[\s\S]*?\}\);/g) || [];
  assert.ok(pushes.length >= VALIDATOR_RULES.length - 1);
  for (const push of pushes) assert.match(push, /rule: "/, push);
});
