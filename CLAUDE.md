# Notes for Claude

Instructions for any Claude session working in this repo.

## Site lessons (shared across all of Jesse's sites)

Jesse kept fixing the same things by hand after builds (generic design, copy that sounds like AI, broken mobile layouts). Those fixes are rules in the private repo `Jesse3L/site-lessons`.

- **Before building or changing pages:** attach `Jesse3L/site-lessons` (add_repo, read access is enough to read; push access to log), clone it, and read `LESSONS.md`. Its rules apply here on top of this repo's own docs; where they conflict, the stricter rule wins, and this repo's protections for prices, checkout and SEO always win.
- **Before shipping:** run `node <site-lessons>/scripts/check-text.mjs <built folder>` and `node <site-lessons>/scripts/check-mobile.mjs <local url> <new or changed paths>` (setup in its HOW-IT-WORKS.md), fix every FAIL, and add `Lessons check: all pass` (or what failed and why) to the PR or final message.
- **When Jesse asks for a design, copy or mobile fix in chat:** make the fix, then log it in `site-lessons` as HOW-IT-WORKS.md describes (a new Candidate line, or promote a repeat to a rule) and push to its `main` with a message starting `lesson:`. Content requests like "add a page" or "change the price" are not lessons.
