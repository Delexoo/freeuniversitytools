# Contributing

Thanks for helping keep the directory useful. The usual contribution is a tool suggestion or a correction. Site changes are welcome too.

## Suggest a tool

Open a [tool suggestion](https://github.com/Delexoo/freeuniversitytools/issues/new?template=tool_suggestion.yml). Include:

- The name students would search for
- The public URL, with no campaign or referral parameters
- The category that fits: study, writing, research, AI, design, productivity, or another shelf already on the site
- What a student can do without paying
- Whether you built it, work on it, or were asked to submit it

A free tier is enough. Say what the free tier includes and what stays paid. A listing is not an endorsement, and prices change.

We skip tools that require payment to do the thing you are suggesting, broken or parked domains, and listings whose main purpose is piracy, cheating, or malware.

## Report a problem

Open a [correction](https://github.com/Delexoo/freeuniversitytools/issues/new?template=correction.yml) for a broken link, a wrong category, a price that changed, or a description that overclaims what is free.

For a security problem in this repository or on freeuniversitytools.com, follow [SECURITY.md](SECURITY.md). Do not file that as a public issue.

## Change the site

1. Fork the repository and create a branch.
2. Keep the change focused. A new listing and a redesign should not share one pull request.
3. Match the surrounding code. The catalog source is `data/student-directory.html`. Search and the home graph read `data/scroll-tools.json`, `data/home-graph-tools.json`, and `data/home-categories.json`. Scraped descriptions and category moves come from the Obscura pipeline in [scripts/enrich_tool_blurbs.md](scripts/enrich_tool_blurbs.md).
4. Preview locally:

```bash
npx --yes serve -l 4173 .
```

Then open `http://127.0.0.1:4173/` and search for the tool you added.

5. Open a pull request that says what changed and how you checked it.

Do not commit secrets, `.env` files, or generated caches. Third-party names, logos, and icons stay the property of their owners. This repository’s own code is under the [MIT License](LICENSE).

## Questions

The maintainer is Delexo. For a quick note, Telegram [@delexxo](https://t.me/delexxo) works. For anything that should stay in the project history, use an issue.
