import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { homeRedirectScript } from "../scripts/home-redirect.mjs";

function redirectFor(search, hash = "") {
  let target = null;
  const location = { search, hash, replace: (url) => { target = url; } };
  vm.runInNewContext(homeRedirectScript(["release-notes", "translate-agent", "Bad Slug"]), { location, URLSearchParams });
  return target;
}

test("old card links go to the static card page only for slugs that have one", () => {
  assert.equal(redirectFor("?card=release-notes", "#skills"), "/cards/release-notes/#skills");
  // Other parameters, such as attribution, survive; only the consumed card parameter goes.
  assert.equal(
    redirectFor("?utm_source=newsletter&card=release-notes&ref=hn", "#skills"),
    "/cards/release-notes/?utm_source=newsletter&ref=hn#skills"
  );
  // Well-formed but retired or unknown: keep the directory fallback with the query.
  assert.equal(redirectFor("?card=retired-agent"), "/directory/?card=retired-agent");
  assert.equal(redirectFor("?card=..%2Fetc"), "/directory/?card=..%2Fetc");
});

test("tab links and the plain homepage keep their behavior", () => {
  assert.equal(redirectFor("?tab=validator"), "/validator/");
  assert.equal(redirectFor("?tab=directory&card=release-notes"), "/directory/?card=release-notes");
  assert.equal(redirectFor(""), null);
});

test("only well-formed slugs are embedded", () => {
  assert.doesNotMatch(homeRedirectScript(["ok-slug", "Bad Slug", "</script>"]), /Bad Slug|<\/script>/);
});
