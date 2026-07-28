import { hasTrafficRouting } from '../services/routesKey'
import { Field } from './ui/Field'

type Props = {
  value: string
  onChange: (value: string) => void
}

// The platform's date picker, and no other.
//
// Every hand rolled one is worse than the one already on the device: that one
// knows the locale, the week start, the keyboard, the screen reader and how big
// a thumb is, and it costs zero bytes. All this adds is a colour scheme, so the
// popover it opens is not a white sheet over a night map, and the single line
// that has to be said somewhere about what the time does and does not change.
//
// It used to say the hour changed nothing, which was true of a free-flow router
// and is the first thing to stop being true once there is a departure time to
// send. The hint follows whichever is actually the case.
export function WhenField({ value, onChange }: Props) {
  const hint = hasTrafficRouting()
    ? 'Every drive is re-measured for this time, traffic and all.'
    : 'Driving times are free flow, so the hour you pick does not change them.'
  return <Field label="When" hint={hint}>
    {(props) => <input
      {...props}
      type="datetime-local"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />}
  </Field>
}
