"use client";

import type { ReactNode } from "react";
import { Button } from "@/components/ui";
import type { Change } from "@/lib/cdf/types";

export type SaveState = {
  busy: boolean;
  error: string;
  onClose: () => void;
  clearError: () => void;
  submit: (build: () => Change) => void;
};

export function EditorForm({
  state,
  build,
  children,
  saveLabel = "儲存",
  disabled,
}: {
  state: SaveState;
  build: () => Change;
  children: ReactNode;
  saveLabel?: string;
  disabled?: boolean;
}) {
  return (
    <form
      className="flex min-h-0 flex-col"
      aria-busy={state.busy}
      onSubmit={(event) => {
        event.preventDefault();
        state.submit(build);
      }}
    >
      <div className="min-h-0 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 sm:py-5">
        <fieldset disabled={state.busy} className="min-w-0 space-y-5">
          <legend className="sr-only">編輯資料</legend>
          {children}
        </fieldset>
      </div>
      <footer className="shrink-0 border-t border-border px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6">
        {state.error && (
          <p
            role="alert"
            className="mb-3 max-h-28 overflow-y-auto rounded-lg border border-error/30 bg-error/10 px-3 py-2 text-sm text-red-300"
          >
            {state.error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="ghost"
            disabled={state.busy}
            onClick={state.onClose}
          >
            關閉
          </Button>
          <button
            type="submit"
            className="btn-primary min-w-24"
            disabled={state.busy || disabled}
          >
            {state.busy ? "儲存中…" : saveLabel}
          </button>
        </div>
      </footer>
    </form>
  );
}
