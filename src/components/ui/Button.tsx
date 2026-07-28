import type { ButtonHTMLAttributes } from 'react'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'link'

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant
  size?: 'sm' | 'md'
}

// Every button in the app is 44px tall and shaped the same way. The variant
// chooses what it says about itself, never its size, because a secondary action
// is not a smaller target than a primary one.
export function Button({ variant = 'secondary', size = 'md', className = '', type = 'button', ...rest }: Props) {
  const classes = ['btn', `btn-${variant}`, size === 'sm' ? 'btn-sm' : '', className].filter(Boolean).join(' ')
  return <button type={type} className={classes} {...rest} />
}
