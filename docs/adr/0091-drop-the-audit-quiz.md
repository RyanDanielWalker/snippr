# 0091. Drop the audit quiz

- **Status:** Accepted
- **Date:** 2026-12-05
- **Related:** `docs/ROADMAP.md`, `.claude/skills/audit/SKILL.md`, [0087](./0087-close-1-7-and-scope-1-7-1-to-the-december-audits-findings.md), [0090](./0090-close-1-7-1-and-scope-1-7-2-to-testing-what-isnt-tested.md)

## In plain English

The audit's quiz is off the roadmap for good. Ryan doesn't want it. Audits stop pointing out that it hasn't run, and no milestone puts it back.

## Context

The quiz is the part of `/audit` where Ryan answers, one at a time, the questions an engineer would likely ask about the code. Audits since October kept noting that it had never run, and [0087](./0087-close-1-7-and-scope-1-7-1-to-the-december-audits-findings.md) made it a 1.7.1 item so it couldn't keep being skipped without anyone deciding to skip it.

On 2026-12-03 Ryan took it off 1.7.1 ("take it off"), and it went to Parked. The same day, [0090](./0090-close-1-7-1-and-scope-1-7-2-to-testing-what-isnt-tested.md) put it back on 1.7.2 as one of Ryan's steps. That was Claude's reasoning: the quiz had been part of the option Ryan picked. Ryan hadn't asked for it back.

On 2026-12-05 Ryan said: "I thought we did away with the quiz? It seems like it's back now. I don't care about the quiz anymore."

So the decision 0087 was looking for has now been made: someone decided to skip it.

## Decision

- The quiz item comes off 1.7.2, and the roadmap lists it under "Not planned" with a link here, so a later session sees it was dropped on purpose.
- `/audit` no longer flags that the quiz hasn't run, and doesn't suggest it as a roadmap item. Its interview questions stay in the report, since reading them costs nothing. Its offer to run the quiz after the report stays too. Ryan can ignore it, and it only runs if he picks it.
- This replaces the quiz parts of [0087](./0087-close-1-7-and-scope-1-7-1-to-the-december-audits-findings.md) (the quiz as a milestone item) and [0090](./0090-close-1-7-1-and-scope-1-7-2-to-testing-what-isnt-tested.md) (the quiz back on 1.7.2 as Ryan's step). The rest of both stands.

## Consequences

- **Good:** the roadmap no longer carries an item Ryan doesn't intend to do, and audits stop raising it each time.
- **Bad:** the thing the quiz checked goes unchecked: whether Ryan could explain the code himself, without the docs open. The docs and ADRs are still written for him to learn from ([0033](./0033-write-docs-to-learn-from-and-leave-nothing-for-ryan.md)), and each audit's interview questions come with their answers.
- **Lesson:** a milestone item Ryan took off doesn't come back unless he asks for it. 0090 brought it back on Claude's inference, and that caused the confusion this ADR clears up.
