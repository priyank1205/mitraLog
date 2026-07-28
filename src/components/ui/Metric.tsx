type Props = {
  label: string
  value: string
  /** The one figure the screen is actually about. At most one per view. */
  hero?: boolean
}

// A labelled figure in the display face. The minutes are the payload of the
// whole app, so they get the serif and the label stays out of the way.
export function Metric({ label, value, hero = false }: Props) {
  return <div className={`metric ${hero ? 'metric-hero' : ''}`}>
    <span className="metric-label">{label}</span>
    <strong className="metric-value">{value}</strong>
  </div>
}
