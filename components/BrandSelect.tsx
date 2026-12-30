"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export type SelectOption = { value: string; label: string; detail?: string; swatch?: string };

export function BrandSelect({
  value, onChange, options, ariaLabel, placeholder, variant = "default"
}: {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  ariaLabel: string;
  placeholder?: string;
  variant?: "default" | "filter" | "quantity";
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLUListElement>(null);
  const search = useRef({ text: "", time: 0 });
  const listId = useId();
  const selected = Math.max(0, options.findIndex(option => option.value === value));
  const label = !value && placeholder ? placeholder : options[selected]?.label;

  // Keep the list clear of the sticky header and order bar, including when
  // the trigger sits at either edge of a narrow screen.
  useLayoutEffect(() => {
    const button = trigger.current, list = panel.current;
    if (!open || !button || !list) return;
    const position = () => {
      const anchor = button.getBoundingClientRect();
      const top = (document.querySelector(".site-header")?.getBoundingClientRect().bottom ?? 0) + 8;
      const bottom = (document.querySelector(".pdpx-bottombar")?.getBoundingClientRect().top ?? innerHeight) - 8;
      if (anchor.bottom < top || anchor.top > bottom) { setOpen(false); return; }
      const below = bottom - anchor.bottom - 6, above = anchor.top - top - 6;
      const up = below < list.scrollHeight && above > below;
      list.dataset.placement = up ? "above" : "below";
      list.style.minWidth = anchor.width + "px";
      list.style.maxHeight = Math.max(0, up ? above : below) + "px";
      const width = list.offsetWidth;
      const left = variant === "quantity" ? anchor.right - width : anchor.left;
      list.style.left = Math.max(12, Math.min(left, document.documentElement.clientWidth - width - 12)) + "px";
      list.style.top = up ? "auto" : anchor.bottom + 6 + "px";
      list.style.bottom = up ? innerHeight - anchor.top + 6 + "px" : "auto";
    };
    const dismiss = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!button.contains(target) && !list.contains(target)) setOpen(false);
    };
    position();
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position);
    document.addEventListener("pointerdown", dismiss);
    return () => {
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position);
      document.removeEventListener("pointerdown", dismiss);
    };
  }, [open, variant]);

  useLayoutEffect(() => {
    const list = panel.current;
    const option = list?.children[active] as HTMLElement | undefined;
    if (!list || !option) return;
    if (option.offsetTop < list.scrollTop) list.scrollTop = option.offsetTop;
    const end = option.offsetTop + option.offsetHeight;
    if (end > list.scrollTop + list.clientHeight) list.scrollTop = end - list.clientHeight;
  }, [open, active]);

  function show(index = selected) {
    // Safari leaves the button unfocused after a pointer or touch activation.
    trigger.current?.focus({ preventScroll: true });
    setActive(index);
    setOpen(true);
  }

  function commit(index: number) {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
    const choice = options[index];
    if (choice && choice.value !== value) onChange(choice.value);
  }

  function onKeyDown(event: React.KeyboardEvent) {
    const { key } = event;
    if (event.isDefaultPrevented() || event.nativeEvent.isComposing) return;
    if (key === "Tab") { setOpen(false); return; }
    if (key === "Escape" && open) { setOpen(false); event.stopPropagation(); }
    else if (key === "Enter" || key === " ") open ? commit(active) : show();
    else if (key === "ArrowDown" || key === "ArrowUp") {
      const delta = key === "ArrowDown" ? 1 : -1;
      show(open ? Math.max(0, Math.min(options.length - 1, active + delta)) : selected);
    } else if (key === "Home" || key === "End") show(key === "Home" ? 0 : options.length - 1);
    else if (key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
      const now = Date.now();
      const text = (now - search.current.time < 650 ? search.current.text : "") + key.toLowerCase();
      search.current = { text, time: now };
      const index = options.findIndex(o => o.label.toLowerCase().replaceAll(",", "").startsWith(text));
      if (index >= 0) show(index);
    } else return;
    event.preventDefault();
  }

  return (
    <div className={`brand-select brand-select--${variant}`} data-active={!!value}>
      <button
        ref={trigger} type="button" role="combobox"
        className={`brand-select-trigger${open ? " brand-select-trigger--open" : ""}`}
        aria-label={ariaLabel} aria-haspopup="listbox" aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-describedby={listId + "-value"}
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        onClick={() => open ? setOpen(false) : show()}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
      >
        <span className="brand-select-value" id={listId + "-value"}>{label}</span>
        <svg className="brand-select-arrow" width="12" height="8" viewBox="0 0 12 8" aria-hidden="true">
          <path d="m1 1.5 5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.6" />
        </svg>
      </button>
      {open && createPortal(
        <ul className="brand-select-panel" role="listbox" ref={panel} id={listId} aria-label={ariaLabel}
          onMouseDown={e => e.preventDefault()}>
          {options.map((option, index) => (
            <li key={option.value} role="option" id={`${listId}-${index}`}
              aria-selected={index === selected}
              className={`brand-select-option${index === active ? " brand-select-option--active" : ""}`}
              onPointerMove={e => { if (e.pointerType === "mouse") setActive(index); }}
              onClick={() => commit(index)}>
              {option.swatch && <i aria-hidden style={{ background: option.swatch }} />}
              <span>{option.label}</span>
              {option.detail && <small>{option.detail}</small>}
              <svg width="14" height="12" viewBox="0 0 14 12" aria-hidden="true">
                <path d="m1 6 4 4 8-8" stroke="currentColor" strokeWidth="1.7" fill="none" />
              </svg>
            </li>
          ))}
        </ul>, document.body
      )}
    </div>
  );
}
