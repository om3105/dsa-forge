# Contributing to DSA Forge

DSA Forge helps learners build interview-ready data structures and algorithms skills in Python and Java. We welcome original lessons, reliable tests, accessibility improvements and fixes to the learning experience.

## Your first pull request

Pick one small open issue and check that nobody has already opened a PR for it. Leave a short comment describing what you plan to test. A documentation correction is welcome too.

1. Click **Fork** on [DSA Forge](https://github.com/om3105/dsa-forge). Install Git and Node.js 24.
2. In a terminal, replace YOUR-USERNAME with your GitHub name and run these commands.

```sh
git clone https://github.com/YOUR-USERNAME/dsa-forge.git
cd dsa-forge
git switch -c fix/my-first-change
npm ci
npm test
```

3. Open the folder in an editor. For a test contribution, start in `scripts/core.test.ts`. Reproduce the problem before editing the implementation. No cloud account or Docker is needed for unit tests.
4. Run `npm test`, `npm run typecheck`, `npm run verify:map` and `npm run build`. For judge work also install Python 3.12 and JDK 17 and run `npm run verify:problems`. If expected outputs legitimately changed, regenerate them with `npm run gen:expected` and explain why.
5. Review `git status` and `git diff`. Stage just your changed files. Adjust the file and message below for your work.

```sh
git add scripts/core.test.ts
git diff --cached
git commit -m "Cover a review scheduling edge case"
git push -u origin fix/my-first-change
```

6. On GitHub, choose **Compare & pull request** against `om3105/dsa-forge` → `main`. Describe the learner benefit, issue number, checks and limitations. A draft is fine if you need feedback. Update the same branch for review comments.

## Development checklist

1. Find an open issue or describe a new improvement. Check for duplicates and discuss scope before substantial changes.
2. Fork the repository, clone your fork and create a focused branch.
3. Install Node.js 24, plus Python 3.12 and JDK 17 for judge work. Run `npm ci`, then `npm test`. For interactive use only, follow the [Firebase setup](README.md#running-it-locally). Never commit credentials or use production learner data.
4. Start with `npm run dev`. See the main README for the runner and browser execution options.
5. Make a small, coherent change; include evidence of how you tested it. Run `npm run typecheck`, `npm run verify:map` and, for problem or judge changes, `npm run verify:problems`. The last command needs Python and Java installed. Run `npm run build`. For runner changes, also run `node --check runner/server.js` and `docker build -t dsa-forge-runner:dev runner`.
6. Submit a PR from your fork describing the learner benefit, approach, tests and limitations. Link the issue if relevant.

## Choosing a change

- For a judge bug, begin with a minimal original input and expected result in `scripts/core.test.ts`. Follow it through `src/lib/harness.ts` and `src/lib/judge.ts`.
- For a lesson, check both course variants under `src/data/lessons` and the unlock logic in `src/lib/flow.ts`. Include a walkthrough from a new learner's perspective.
- For UI changes, report keyboard navigation, mobile layout and the browser you tested. Use made-up sample data in screenshots.

Read [scope and credits](THIRD_PARTY.md). Submit original software under MIT. For teaching content, explain authorship and permissions before submission.

## Firestore security rules

`firestore.rules` restricts every account to its own `users/{uid}/...` subtree. `scripts/emulator/firestore-rules.test.ts` exercises the profile, settings, course and code paths with the synthetic users `synthetic-owner-uid` and `synthetic-other-uid`, asserting owner reads and writes succeed and anonymous and cross-account access is denied. The checks run entirely against the local Firestore emulator under the synthetic project ID `dsa-forge-rules-test`; they never contact production, need no cloud account or login, and require a JDK on the PATH.

```sh
npm run verify:rules
```

That script wraps `firebase emulators:exec --only firestore --project dsa-forge-rules-test`, which starts the emulator, runs the test file and shuts everything down. To debug interactively you can instead start the emulator yourself:

```sh
npx firebase emulators:start --only firestore --project dsa-forge-rules-test
```

## Content standards

Use original explanations, examples and test cases. Link to external problems rather than reproducing protected statements, solutions or tests. Check constraints, edge cases, time and space complexity, and parity between languages where applicable. Do not hand-edit generated expected outputs; follow the reference-solution workflow in the README.

## Review and safety

Changes must solve a real problem and be understandable to their author. Disclose substantial AI assistance and verify generated material. Reviewers may request changes or close duplicates, generated spam or contributions without a clear benefit. Never run security experiments on production infrastructure. Report vulnerabilities privately using the repository's security reporting channel if enabled; otherwise request a private channel without publishing exploit details.

Be respectful. Participation is voluntary, with no requirement to star, fork or submit a PR. Maintainers decide whether a change is appropriate based on quality, scope and tests, not contribution counts.
