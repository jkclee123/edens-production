import { createFileRoute } from "@tanstack/react-router";

import { useState, useEffect, useRef, useCallback } from "react";
import { LogOut } from "lucide-react";
import { signOut, useSession } from "@/lib/session";
import { useQuery, useMutation } from "@/lib/data";
import { PushSettings } from "@/components/PushSettings";
import { CdfTeacherAssignments } from "@/components/settings/CdfTeacherAssignments";
import { Loading } from "@/components/Loading";
import { Input, Button, DailyVerseDivider } from "@/components/ui";

function SettingsPage() {
  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl md:text-3xl font-bold text-foreground font-display tracking-tight">
          設定
        </h1>
        <Button type="button" variant="ghost" onClick={() => void signOut()}>
          <LogOut className="size-4" aria-hidden="true" />
          登出
        </Button>
      </div>
      <DailyVerseDivider />
      <ProfileSettings />
    </div>
  );
}

function ProfileSettings() {
  const { data: session, status } = useSession();
  const user = useQuery("users.getCurrent", {});
  const updateName = useMutation("users.updateName");

  const [isEditing, setIsEditing] = useState(false);
  const [nameValue, setNameValue] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Sync local state with database value
  useEffect(() => {
    if (user?.name) {
      setNameValue(user.name);
    }
  }, [user?.name]);

  // Focus input when entering edit mode
  useEffect(() => {
    if (isEditing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [isEditing]);

  const handleStartEdit = useCallback(() => {
    if (user?.name) {
      setNameValue(user.name);
    }
    setIsEditing(true);
    setError(null);
  }, [user?.name]);

  const handleCancelEdit = useCallback(() => {
    setIsEditing(false);
    if (user?.name) {
      setNameValue(user.name);
    }
    setError(null);
  }, [user?.name]);

  const handleSave = useCallback(async () => {
    const trimmed = nameValue.trim();
    if (!trimmed) {
      setError("名稱不能為空");
      return;
    }

    if (trimmed === user?.name) {
      setIsEditing(false);
      return;
    }

    setIsSaving(true);
    setError(null);

    try {
      await updateName({ name: trimmed });
      setIsEditing(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "無法更新名稱");
    } finally {
      setIsSaving(false);
    }
  }, [nameValue, user?.name, updateName]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Escape") {
        handleCancelEdit();
      } else if (e.key === "Enter") {
        handleSave();
      }
    },
    [handleCancelEdit, handleSave]
  );

  if (status === "loading" || user === undefined) {
    return <Loading />;
  }

  if (!user) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh]">
        <p className="text-2xl font-bold text-foreground mb-4">
          Not Signed In
        </p>
      </div>
    );
  }

  return (
    <>
      <div className="bg-surface-elevated border border-border rounded-lg p-6">
        <div className="space-y-6">
          {/* Name field with edit/save pattern */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-sm font-medium text-text-muted">
                名稱
              </label>
              {!isEditing && (
                <button
                  onClick={handleStartEdit}
                  className="p-1.5 rounded-md text-text-muted hover:text-foreground hover:bg-surface transition-colors"
                  aria-label="編輯名稱"
                >
                  <svg
                    className="w-4 h-4"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
                    />
                  </svg>
                </button>
              )}
            </div>

            {isEditing ? (
              <div className="space-y-3" onKeyDown={handleKeyDown}>
                <Input
                  ref={inputRef}
                  value={nameValue}
                  onChange={(e) => {
                    setNameValue(e.target.value);
                    if (error) setError(null);
                  }}
                  disabled={isSaving}
                  placeholder="輸入名稱..."
                  error={error || undefined}
                />

                <div className="flex items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="md"
                    onClick={handleCancelEdit}
                    disabled={isSaving}
                  >
                    取消
                  </Button>
                  <Button
                    type="button"
                    size="md"
                    onClick={handleSave}
                    isLoading={isSaving}
                    disabled={!nameValue.trim()}
                  >
                    儲存
                  </Button>
                </div>
              </div>
            ) : (
              <p className="text-lg text-foreground">{user.name}</p>
            )}
          </div>

          <div>
            <label className="block text-sm font-medium text-text-muted mb-1">
              電郵地址
            </label>
            <p className="text-lg text-foreground">{user.email}</p>
          </div>
        </div>
      </div>
      <PushSettings isOwner={!!session?.isCdfOwner} />
      {session?.isCdfOwner && <CdfTeacherAssignments />}
    </>
  );
}

export const Route = createFileRoute("/_crew/settings/profile")({
  component: SettingsPage,
});
