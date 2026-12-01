import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  type ButtonHTMLAttributes,
  type ReactNode,
} from 'react';
import { ToolbarIcon, type ToolbarIconName } from '../book/ToolbarIcon';
import { attachHoldHint } from './hold-hint';

export type IconButtonProps = Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'title' | 'aria-label' | 'children'
> & {
  /** The button's name: its `aria-label`, and the hint unless `hint` says more. */
  label: string;
  /** Hint text when it should say more than the name, e.g. a shortcut ("Return (Alt+Backspace)"). */
  hint?: string;
  icon?: ToolbarIconName;
  /** Extra content after the icon (a visible label, a color swatch, a custom drawing). */
  children?: ReactNode;
};

/**
 * A button that shows its name when held (touch, S Pen), hovered (mouse) or focused (keyboard),
 * T2.8.3. Replaces ad-hoc `title` attributes; screen readers get the name from `aria-label`.
 */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, hint, icon, children, type = 'button', ...rest },
  ref,
) {
  const own = useRef<HTMLButtonElement>(null);
  useImperativeHandle(ref, () => own.current as HTMLButtonElement);
  const text = useRef(hint ?? label);
  useEffect(() => {
    text.current = hint ?? label;
  }, [hint, label]);
  useEffect(() => {
    const el = own.current;
    if (!el) return;
    return attachHoldHint(el, () => text.current);
  }, []);
  return (
    <button ref={own} type={type} aria-label={label} {...rest}>
      {icon && <ToolbarIcon name={icon} />}
      {children}
    </button>
  );
});
