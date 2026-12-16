import { useLayoutEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
export function Popup({
  label,
  styleName,
  close,
  children,
}: {
  label: string;
  styleName: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={"shop-popup " + styleName}
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target !== e.currentTarget) return;
        const box = e.currentTarget.getBoundingClientRect();
        if (
          e.clientX < box.left ||
          e.clientX > box.right ||
          e.clientY < box.top ||
          e.clientY > box.bottom
        )
          close();
      }}
    >
      <button className="dismiss" aria-label="关闭" onClick={close}>
        <X />
      </button>
      {children}
    </dialog>
  );
}
