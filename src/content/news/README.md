# News articles

Each file in this folder is one dated article on the Agent2Agent (A2A) protocol or the wider AI agent ecosystem. The build turns every article into:

- a page at `/news/<slug>/` with `NewsArticle` JSON-LD,
- a Markdown copy at `/news/<slug>.md`,
- an entry in `/news/` (the listing), `/news/feed.xml` (RSS), `/news/index.json`, `/llms.txt` and `/sitemap.xml`.

## Add an article

1. Create `src/content/news/YYYY-MM-DD-short-slug.md`. The date is the publication date (UTC) and must match the `date` field. Use lowercase letters, digits and hyphens for the slug, for example `2026-12-14-a2a-python-sdk-release.md`.
2. Fill in the front matter and body as shown below.
3. Run `npm run validate:news && npm test && npm run build`, then open a pull request titled `News: <article title>`.

```markdown
---
title: "A2A Python SDK adds streaming task updates"
date: 2026-12-14
summary: "One or two plain sentences that say what happened and why it matters to people building with A2A."
tags: [a2a, sdk, python]
sources:
  - title: "a2a-python v1.2.0 release notes"
    url: https://github.com/a2aproject/a2a-python/releases/tag/v1.2.0
    publisher: GitHub
    date: 2026-12-13
  - title: "Announcement post title"
    url: https://example.com/blog/post
---
Body in Markdown. Start with what happened, then the details a developer needs.

## What changed

- Facts from the sources, each traceable to a link above.
```

### Front matter fields

| Field | Required | Rules |
| --- | --- | --- |
| `title` | yes | 10 to 120 characters, unique across articles. Use double quotes if it contains `:` or `#`. |
| `date` | yes | `YYYY-MM-DD`, same as the file name, not in the future. |
| `summary` | yes | 40 to 300 characters. Shown in the listing, feed and meta description. |
| `tags` | no | Up to 8, lowercase with hyphens, written as `[a2a, release]`. |
| `sources` | yes | At least one. Each has `title` and an `https` `url`; `publisher` and `date` (`YYYY-MM-DD`) are optional. No repeated URLs. |
| `updated` | no | `YYYY-MM-DD` if the article is corrected later. |

Source entries start with two spaces and `- `, and their other fields use four spaces. Strings may be bare or in double quotes; single quotes are rejected.

### Markdown that renders

`##` and `###` headings, paragraphs, `-` and `1.` lists, `>` quotes, fenced code blocks, `` `code` ``, `**bold**`, `*italic*`, and `[links](https://...)` or site paths such as `[validator](/validator/)`. Raw HTML is shown as text, not rendered. Links must be `https` or start with `/`. The body must be at least 200 characters.

## Editorial rules

- Report only what the linked sources say. No invented facts, quotes, numbers, dates or release names. If a detail is uncertain, leave it out or say the source does not confirm it.
- Every factual claim should be traceable to one of the listed sources. Prefer primary sources: the A2A specification and changelog, release notes in the `a2aproject` GitHub organization, and official announcements from the companies involved.
- Write in English, in plain sentences, for developers who build or run agents.
- Skip a day when there is no real news. One good article beats a filler one.
- Do not repeat a story already covered. Check the existing files here first; a follow-up needs new facts.
- Don't copy long passages from a source. Summarize and link.
