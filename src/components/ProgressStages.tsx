import { SUGGEST_PHASES, stageLabel, type SuggestPhase } from '../services/suggest'
import type { Activity } from '../types'

type Props = {
  phase: SuggestPhase
  activity: Activity
}

// The twenty five seconds, itemised.
//
// A disabled button that says "Finding fair venues" for half a minute is
// indistinguishable from one that has crashed, and it hides the one honest
// excuse this app has for being slow: it is making three round trips to free
// servers on your behalf, and it is not allowed to hurry them.
//
// Saying which of the three is happening turns the wait into an account of the
// work. The middle appears on the map at the end of the first one, so from about
// two seconds in there is something true on screen to look at.
export function ProgressStages({ phase, activity }: Props) {
  const current = SUGGEST_PHASES.indexOf(phase)
  return <div className="stages">
    <ol>
      {SUGGEST_PHASES.map((name, index) => <li
        key={name}
        data-state={index < current ? 'done' : index === current ? 'active' : 'waiting'}
      >
        <span className="stage-mark" aria-hidden="true" />
        <span>{stageLabel(name, activity)}</span>
      </li>)}
    </ol>
    {/* One line rather than a live list: a screen reader hearing all three
        re-read on every step would be worse than the spinner this replaced. */}
    <p className="visually-hidden" role="status">{stageLabel(phase, activity)}</p>
  </div>
}
