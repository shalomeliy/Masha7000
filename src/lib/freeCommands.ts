// Voice commands the app does by itself, free and instant, without asking Claude (the user's request,
// 2026-11-07: spend the Anthropic credit only on what really needs it). Two kinds:
//  - a fixed core: open a screen, the assistant's buttons, "who works tomorrow";
//  - actions learned from Claude: every confirmed request keeps what was said and what was done
//    (AssistantExample.action). From these the app learns the action words ("תפתח עבודה", "חולה"),
//    words of the manager's own that its lists do not have ("מטפסים" = טפסן), and which details the
//    action needs. A new request said the same way, with other names, days and places, is then done here.
// Safety: a request is handled here only when every word of it is explained; anything else goes to
// Claude. Nothing is saved without the manager's yes, as with Claude. Spikes: docs/spikes/free-commands.md,
// docs/spikes/learn-actions.md. Hebrew only: in another language everything goes to Claude.

export { NOT_DESCRIPTION, WORK_START, OTHER_JOB, FILLER, plus, words, bare, dayText } from './free/words'
export { type Learned, type PendingJob, type Local, type PendingCar, type PendingWho, type PendingFill } from './free/types'
export { QUESTIONS, missingOf } from './free/jobFields'
export { type Found, find } from './free/find'
export { exampleAction, learn, reader } from './free/learn'
export { whoSick, whoWorks } from './free/answers'
export { continueJob } from './free/jobs'
export { sickPlan, nearWorkers } from './free/sick'
export { carFix } from './free/carEdits'
export { handleFree } from './free/handle'
export { continueWho, pickedOption, continueCar } from './free/followUps'
export { type Split, splitFree, joinSummaries, mergeProposals, knownResult, claudePart } from './free/split'
export { whyNotFree } from './free/whyNot'
export { type Usage, usage, countTurn } from './free/usage'
export { continueFill } from './free/fillGaps'
