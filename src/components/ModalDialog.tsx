"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

interface ModalDialogProps {
  open: boolean;
  onClose: () => void;
  titleId: string;
  title: string;
  subtitle?: string;
  children: ReactNode;
}

/**
 * Accessible native <dialog> modal following modern-web-guidance:
 * - Opened via showModal() so browser handles top layer, focus containment, inert background, and Esc.
 * - Uses declarative closedby="any" with pointerdown/pointerup bounding-box fallback where unsupported (Safari).
 * - Never adds redundant role="dialog" or aria-modal.
 */
export function ModalDialog({
  open,
  onClose,
  titleId,
  title,
  subtitle,
  children,
}: ModalDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Fallback light-dismiss for browsers without HTMLDialogElement.prototype.closedBy (e.g. Safari)
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (typeof HTMLDialogElement !== "undefined" && "closedBy" in HTMLDialogElement.prototype) {
      return;
    }

    const isOutside = (event: PointerEvent) => {
      const rect = dialog.getBoundingClientRect();
      return (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      );
    };

    let pressedOutside = false;
    const handlePointerDown = (event: PointerEvent) => {
      pressedOutside = isOutside(event);
    };
    const handlePointerUp = (event: PointerEvent) => {
      if (pressedOutside && isOutside(event) && dialog.open) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener("pointerdown", handlePointerDown);
    dialog.addEventListener("pointerup", handlePointerUp);
    return () => {
      dialog.removeEventListener("pointerdown", handlePointerDown);
      dialog.removeEventListener("pointerup", handlePointerUp);
    };
  }, []);

  const handleNativeClose = () => {
    const dialog = dialogRef.current;
    if (dialog) {
      dialog.returnValue = "";
    }
    onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      className="pulse-dialog"
      aria-labelledby={titleId}
      onClose={handleNativeClose}
      {...({ closedby: "any" } as Record<string, string>)}
    >
      <div
        className="flex shrink-0 items-start justify-between gap-4 border-b px-5 py-4"
        style={{
          backgroundColor: "var(--surface-solid)",
          borderColor: "var(--border-subtle)",
        }}
      >
        <div>
          <h1 id={titleId} className="font-display text-lg font-bold tracking-tight">
            {title}
          </h1>
          {subtitle ? (
            <p className="mt-0.5 text-sm" style={{ color: "var(--text-secondary)" }}>
              {subtitle}
            </p>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          aria-label={`Close ${title}`}
          autoFocus
          className="touch-target inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition hover:opacity-80"
          style={{
            borderColor: "var(--border-subtle)",
            backgroundColor: "var(--surface-subtle)",
            color: "var(--text-primary)",
          }}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <div className="thin-scrollbar min-h-0 flex-1 overflow-y-auto p-5">{children}</div>
    </dialog>
  );
}
