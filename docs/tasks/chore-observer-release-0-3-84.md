# next-observer 0.3.84: the release 0.3.83 was meant to be

Asked: the 0.3.83 publish (`+ next-observer@0.3.83`), checked from the registry

## Why

next-observer 0.3.83 was published from the `feat/observer-instrument-skill` checkout instead of master. It has the
instrument-next-app skill, but not the fix from #223 that creates the folders of the database files. So the `observe`
script the skill writes still fails on a fresh clone with "unable to open database file". npm does not take the same
version twice, so the fix goes out as 0.3.84, published from master.

## Files

- `packages/next-observer/package.json`: version 0.3.84

## Out of scope

- Any code change: master already has both #223 and #224

## Done when

- Published from master (`git log -1` = the merge of this PR). From the registry:
  - `dist/cli.js` of 0.3.84 creates the database folders;
  - `skills/` has all three skills.
- The scratch shop's own `npm run observe`, with no `.observe/` folder, starts on 0.3.84 and creates the folder.
- After 0.3.84 is out, the owner deprecates 0.3.83 on npm with a pointer to 0.3.84 (an npm command, not part of the
  diff). `npm view next-observer@0.3.83 deprecated` shows the message.

Max lines: 4
Status: approved
