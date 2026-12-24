# Contributing

Build with Node.js 24 and npm. Work on a focused branch off `main`. Write a Conventional Commit for each coherent behavior change, including its tests. Open a pull request describing the user-visible outcome, a failure case, and the commands you ran.

Run `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build` before requesting review. Exercise the entry point affected by the change. Address review findings and merge only after checks pass on the current revision. Preserve individual commits when merging reviewed work.

Public fixtures must be synthetic. Keep service keys, recordings, machine-specific configuration, generated builds and drafts outside the repository. PR checks run offline against fixtures after dependencies are installed. Product claims about learners require an observed attempt and permission to report it.
