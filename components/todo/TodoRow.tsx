
import { useState, useCallback } from "react";
import { useMutation, useQuery } from "@/lib/data";
import {
  TodoWithMeta,
  TodoStatus,
  TodoPriority,
  TodoPriorityLabels,
  TodoPriorityClasses,
  isReminderToday,
} from "@/lib/types/todos";
import { InlineTextInput, StatusCheckbox, DatePicker, PhotoCell } from "./fields";
import type { Doc } from "@/lib/types/data";

interface TodoRowProps {
  todo: TodoWithMeta;
  users: Doc<"users">[];
  onReminderFocusChange: (focused: boolean) => void;
}

export function TodoRow({ todo, users, onReminderFocusChange }: TodoRowProps) {
  const [isDeleted, setIsDeleted] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const updateTodo = useMutation("todos.update");
  const deleteTodo = useMutation("todos.remove");
  const currentUser = useQuery("users.getCurrent", {});

  const isToday = isReminderToday(todo.reminderDate);
  const isAssignedToMe =
    !!currentUser && !!todo.assigneeId && currentUser._id === todo.assigneeId;

  const handleUpdate = useCallback(
    async (updates: Parameters<typeof updateTodo>[0], blockRow = true) => {
      setError(null);
      if (blockRow) setIsUpdating(true);
      try {
        await updateTodo(updates);
      } catch (err) {
        setError(err instanceof Error ? err.message : "更新失敗");
      } finally {
        if (blockRow) setIsUpdating(false);
      }
    },
    [updateTodo]
  );

  const handleDelete = useCallback(async () => {
    if (!window.confirm(`真係要刪除任務 ${todo.name}？`)) return;

    setIsDeleted(true);
    setError(null);
    try {
      await deleteTodo({ id: todo._id });
    } catch (err) {
      setError(err instanceof Error ? err.message : "刪除失敗");
      setIsDeleted(false);
    }
  }, [deleteTodo, todo._id, todo.name]);

  if (isDeleted) return null;

  return (
    <>
      <tr
        className={`group transition-colors hover:bg-accent/10 ${isToday
          ? "border-l-4 border-warning bg-warning/10 hover:bg-warning/15"
          : isAssignedToMe
            ? "bg-brand-green/20 hover:bg-brand-green/25"
            : ""
          }`}
      >
        {/* Spacer */}
        <td className="px-0 py-1.5"></td>

        {/* Task name */}
        <td className="px-1 py-1.5">
          <InlineTextInput
            value={todo.name}
            onChange={(value) => {
              if (!value.trim()) return;
              handleUpdate({ id: todo._id, name: value });
            }}
            placeholder="任務名稱"
            className="font-semibold"
            disabled={isUpdating}
          />
        </td>

        {/* Remarks */}
        <td className="px-1 py-1.5">
          <InlineTextInput
            value={todo.remarks ?? ""}
            onChange={(value) =>
              handleUpdate({ id: todo._id, remarks: value })
            }
            placeholder="—"
            className="w-full wrap-break-word text-foreground/80"
            disabled={isUpdating}
          />
        </td>

        {/* Photo */}
        <td className="px-1 py-1.5">
          <PhotoCell
            todoId={todo._id}
            todoName={todo.name}
            photoUrl={todo.photoUrl}

            disabled={isUpdating}
            onError={setError}
          />
        </td>

        {/* Status */}
        <td className="px-1.5 py-1.5 text-center">
          <StatusCheckbox
            value={todo.status as TodoStatus}
            onChange={(value) => handleUpdate({ id: todo._id, status: value })}
            disabled={isUpdating}
          />
        </td>

        {/* Priority */}
        <td className="px-1 py-1.5 whitespace-nowrap @max-[21rem]:px-0.5">
          <select
            value={todo.priority ?? ""}
            onChange={(e) =>
              handleUpdate({
                id: todo._id,
                priority: e.target.value as TodoPriority | "",
              })
            }
            disabled={isUpdating}
            className={`w-full truncate appearance-none border-0 bg-transparent px-1.5 @max-[23.5rem]:px-0.5 @max-[21rem]:px-0 py-1 text-sm cursor-pointer transition-colors hover:bg-surface-elevated/50 focus:outline-none focus:bg-surface-elevated/50 disabled:opacity-50 disabled:cursor-not-allowed ${
              todo.priority
                ? TodoPriorityClasses[todo.priority as TodoPriority]
                : "text-text-muted"
            }`}
          >
            <option value="">—</option>
            {(Object.values(TodoPriority) as TodoPriority[]).map((p) => (
              <option key={p} value={p} className={TodoPriorityClasses[p]}>
                {TodoPriorityLabels[p]}
              </option>
            ))}
          </select>
        </td>

        {/* Assignee */}
        <td className="px-1 py-1.5 whitespace-nowrap">
          <select
            value={todo.assigneeId ?? ""}
            onChange={(e) =>
              handleUpdate({
                id: todo._id,
                assigneeId: e.target.value,
              })
            }
            disabled={isUpdating}
            className={`w-full truncate appearance-none border-0 bg-transparent px-1.5 py-1 text-sm cursor-pointer transition-colors hover:bg-surface-elevated/50 focus:outline-none focus:bg-surface-elevated/50 disabled:opacity-50 disabled:cursor-not-allowed ${isAssignedToMe
              ? "rounded text-brand-green/70 font-bold"
              : todo.assigneeId
                ? "text-foreground/80"
                : "text-text-muted"
              }`}
          >
            <option value="">—</option>
            {users.map((user) => (
              <option key={user._id} value={user._id}>
                {user.name}
              </option>
            ))}
          </select>
        </td>

        {/* Leave space for the delete button next to the narrow actions column. */}
        <td className="py-1.5 pl-1 pr-5">
          <DatePicker
            value={todo.reminderDate}
            time={todo.reminderTime}
            onChange={(update) =>
              handleUpdate({ id: todo._id, ...update }, false)
            }
            onFocusChange={onReminderFocusChange}
            isToday={isToday}
            disabled={isUpdating}
          />
        </td>

        {/* Actions */}
        <td className="px-1 py-1.5">
          <div className="flex items-center justify-end gap-1">
            {todo.canDelete && (
              <button
                type="button"
                onClick={handleDelete}
                disabled={isUpdating}
                className="ml-1 rounded p-1 text-text-muted transition-colors hover:text-error disabled:opacity-40"
                title="刪除任務"
              >
                <svg
                  className="h-4 w-4"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                  />
                </svg>
              </button>
            )}
          </div>
        </td>
      </tr>

      {error && (
        <tr>
          <td colSpan={9} className="px-3 py-2">
            <p className="text-xs text-error animate-fade-in">{error}</p>
          </td>
        </tr>
      )}
    </>
  );
}
