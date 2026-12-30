# The take-over rule as a model

This is not Blood code, and no Blood check has run. This laptop has no `blood` command, no `/workspace`, and no example
or manual to take the syntax from, so I did not write Blood I could not run.

`model.mjs` is the same model in plain JavaScript. It needs only Node, so it also runs on the box:

    node reports/stale-takeover/blood/model.mjs            # the rule, then every mutant, about 20 s
    node reports/stale-takeover/blood/model.mjs whole-copy # one mutant, with the shortest way to break it

It visits every reachable state within its bounds and shares no code with `src/`. A Blood version in `pkg/verify` can take
its state, steps, properties and mutants from here one for one.

## State

- The Room's copy, three phones (Lee leads, Ana is the admin, Sam follows), and every copy ever sent.
- A copy has an epoch, a leader, a rev, `ended`, and two fields, `scroll` and `key`. Each field has the version of its last change.
- A phone holds `line`, what the leader and the Room said, and `kept`, what it showed before a new leader's direct copy.

## Steps

- The leader changes a field.
- Ana or Lee takes the lead from whatever copy that phone shows. An accepted hand-off is the same step.
- The Room or a phone reads any copy ever sent. That covers late, lost, repeated and reordered copies.
- A phone hears the Room's copy.
- The gig ends.

Bounds: 3 changes with 1 lead change, and 2 changes with 2 lead changes.

## Properties

| | Property | Mutants that break it |
|---|---|---|
| P1 | After the Room reads a copy, each field is the later change of the two copies | `room-always-wins` |
| P2 | A direct copy never takes a phone back to an earlier change | `whole-copy`, `scroll-only`, `room-only`, `lead-stamps` |
| P3 | A joined copy that kept something has a rev past both copies | `no-new-rev` |
| P4 | Once every line is back, every phone shows the Room's copy | `room-never-settles` |
| P5 | An ended gig stays ended | `ended-reopens` |

The run stops at the first property broken, so a mutant is listed once even where it breaks more.

## Not in the model

- Undo and tempo, which carry on an earlier change (`from` in `src/gig-state.ts`).
- Copies saved before versions, which go by `recentOps`.
- Phone clocks that disagree. The model gives every change one shared order.

`check:stale-takeover` covers the first two on the real code. Nothing here covers the third.
