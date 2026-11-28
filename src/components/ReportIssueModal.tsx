"use client";

import { ArrowUpRight, ShieldCheck, Smartphone } from "lucide-react";
import { SF_GOV_INTAKE_LINKS } from "@/lib/sfgov";
import { ModalDialog } from "./ModalDialog";

interface ReportIssueModalProps {
  open: boolean;
  onClose: () => void;
}

export function ReportIssueModal({ open, onClose }: ReportIssueModalProps) {
  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      titleId="report-issue-modal-title"
      title="Report a New Issue on SF.gov"
      subtitle="Select the service category below to submit directly to San Francisco 311."
    >
      <div
        className="mb-4 flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed"
        style={{
          borderColor: "var(--border-subtle)",
          backgroundColor: "var(--surface-subtle)",
          color: "var(--text-secondary)",
        }}
      >
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
        <p>
          <strong>Official SF.gov Handoff:</strong> SF 311 Pulse is read-only and never stores your
          contact details or reports. Each button opens the official City and County of San
          Francisco intake form in a new tab.
        </p>
      </div>

      <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2" role="list">
        {SF_GOV_INTAKE_LINKS.map((item) => {
          const isApp = item.id === "mobile-app";
          return (
            <li key={item.id} className="flex">
              <a
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className="group flex flex-1 items-start gap-3 rounded-xl border p-3 transition-all hover:-translate-y-0.5"
                style={{
                  borderColor: "var(--border-subtle)",
                  backgroundColor: "var(--surface-solid)",
                }}
              >
                <span
                  className="mt-1 inline-flex h-3 w-3 shrink-0 rounded-full ring-4"
                  style={{
                    backgroundColor: item.accent,
                    boxShadow: `0 0 0 3px color-mix(in srgb, ${item.accent} 20%, transparent)`,
                  }}
                  aria-hidden="true"
                />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-display text-sm font-semibold group-hover:underline">
                      {item.title}
                    </span>
                    <span
                      className="rounded-full px-2 py-0.5 text-[11px] font-medium"
                      style={{
                        backgroundColor: "var(--surface-subtle)",
                        color: "var(--text-secondary)",
                      }}
                    >
                      {isApp ? (
                        <span className="inline-flex items-center gap-1">
                          <Smartphone className="h-3 w-3" aria-hidden="true" />
                          {item.badge}
                        </span>
                      ) : (
                        item.badge
                      )}
                    </span>
                  </span>
                  <span
                    className="mt-1 block text-xs leading-relaxed"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    {item.subtitle}
                  </span>
                </span>
                <ArrowUpRight
                  className="mt-0.5 h-4 w-4 shrink-0 opacity-60 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-100"
                  aria-hidden="true"
                />
              </a>
            </li>
          );
        })}
      </ul>

      <p className="mt-4 text-center text-xs" style={{ color: "var(--text-secondary)" }}>
        For life-threatening emergencies, always call <strong>911</strong>. For non-emergency police
        dispatch, call <strong>(415) 553-0123</strong>.
      </p>
    </ModalDialog>
  );
}
