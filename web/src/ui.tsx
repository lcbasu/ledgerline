import type { ComponentChildren } from "preact";
import type { CheckState, Outcome } from "../../src/core/types";

export const Mark = ({ size = 22 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 22 22" aria-hidden="true">
    <rect x="2" y="5" width="18" height="2.2" rx="1" fill="#1F5C3F" />
    <rect x="2" y="10" width="18" height="2.2" rx="1" fill="#1F5C3F" />
    <path d="M6 16.5l3 3 7-7" fill="none" stroke="#9A5F07" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
  </svg>
);

const OUTCOME: Record<Outcome, [string, string]> = {
  auto_clear: ["Auto-cleared", "ok"],
  split: ["Pay part, hold part", "warn"],
  hold: ["Hold", "fail"],
  review: ["Needs a look", "info"],
};
export const OutcomeChip = ({ o }: { o: Outcome }) => <span class={`chip ${OUTCOME[o][1]}`}>{OUTCOME[o][0]}</span>;

export const StateChip = ({ s, children }: { s: CheckState; children: ComponentChildren }) => <span class={`chip ${s}`}>{children}</span>;

export const Caret = () => (
  <svg class="caret" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M4 2l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" /></svg>
);

export const timeOf = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false });
export const secs = (ms: number) => (ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);
