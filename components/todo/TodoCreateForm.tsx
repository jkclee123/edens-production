import { useState, useEffect, useId, useRef } from "react";
import { useMutation, useQuery } from "@/lib/data";
import { Button, Input, Select } from "@/components/ui";
import { useUserEmail } from "@/lib/hooks/useUserEmail";
import {
  TodoStatus,
  TodoPriority,
  TodoPriorityLabels,
  dateTimeInputValueToReminder,
} from "@/lib/types/todos";
import { ReminderDateInput } from "./fields/ReminderDateInput";

interface TodoCreateFormProps {
  nameRef: React.Ref<HTMLInputElement>;
  onClose: () => void;
}

export function TodoCreateForm({ nameRef, onClose }: TodoCreateFormProps) {
  const createTodo = useMutation("todos.create");
  const userEmail = useUserEmail();
  const users = useQuery("users.list", {});
  const reminderId = useId();

  const [formData, setFormData] = useState<{
    name: string;
    remarks: string;
    reminder: string;
    assigneeId: string;
    priority: TodoPriority | "";
  }>({
    name: "",
    remarks: "",
    reminder: "",
    assigneeId: "",
    priority: TodoPriority.URGENT,
  });
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const userTouchedAssigneeRef = useRef(false);

  useEffect(() => {
    if (!users || !userEmail) return;
    if (userTouchedAssigneeRef.current) return;
    const selfUser = users.find((u) => u.normalizedEmail === userEmail);
    if (selfUser) {
      setFormData((prev) =>
        prev.assigneeId === selfUser._id
          ? prev
          : { ...prev, assigneeId: selfUser._id }
      );
    }
  }, [users, userEmail]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedName = formData.name.trim();
    if (!trimmedName) {
      setError("任務名稱不能為空");
      return;
    }

    const reminder = dateTimeInputValueToReminder(formData.reminder);
    if (formData.reminder && reminder === undefined) {
      setError("請輸入有效的提醒日期和時間");
      return;
    }

    setIsSubmitting(true);
    try {
      await createTodo({
        name: trimmedName,
        status: TodoStatus.NOT_STARTED,
        remarks: formData.remarks.trim() || undefined,
        ...reminder,
        assigneeId: formData.assigneeId || undefined,
        priority: (formData.priority || undefined) as
          | TodoPriority
          | undefined,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "建立任務失敗");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form
      aria-label="新增任務"
      onSubmit={handleSubmit}
      onKeyDown={(event) => {
        if (
          event.key === "Escape" &&
          !isSubmitting &&
          !event.nativeEvent.isComposing
        ) {
          onClose();
        }
      }}
      className="card"
    >
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Input
          ref={nameRef}
          autoFocus
          label="任務名稱 *"
          value={formData.name}
          onChange={(e) => setFormData({ ...formData, name: e.target.value })}
          placeholder="輸入任務名稱"
          disabled={isSubmitting}
        />

        <div>
          <div className="mb-1.5 flex items-center justify-between text-sm font-medium">
            <label htmlFor={reminderId}>提醒</label>
            {formData.reminder && (
              <button
                type="button"
                className="-my-1.5 rounded px-2 py-1.5 text-red-400 hover:bg-error/10"
                disabled={isSubmitting}
                onClick={() =>
                  setFormData((previous) => ({ ...previous, reminder: "" }))
                }
              >
                清除
              </button>
            )}
          </div>
          <ReminderDateInput
            id={reminderId}
            value={formData.reminder}
            onChange={(reminder) =>
              setFormData((previous) => ({ ...previous, reminder }))
            }
            disabled={isSubmitting}
          />
        </div>

        <Input
          label="備註"
          value={formData.remarks}
          onChange={(e) =>
            setFormData({ ...formData, remarks: e.target.value })
          }
          placeholder="例如：50% 完成、等待審核..."
          disabled={isSubmitting}
        />

        <Select
          label="優先（選填）"
          value={formData.priority}
          onChange={(e) =>
            setFormData({
              ...formData,
              priority: e.target.value as TodoPriority | "",
            })
          }
          options={[
            { value: "", label: "無" },
            ...(Object.values(TodoPriority) as TodoPriority[]).map((p) => ({
              value: p,
              label: TodoPriorityLabels[p],
            })),
          ]}
          disabled={isSubmitting}
        />

        <Select
          label="負責人（選填）"
          value={formData.assigneeId}
          onChange={(e) => {
            userTouchedAssigneeRef.current = true;
            setFormData({ ...formData, assigneeId: e.target.value });
          }}
          options={[
            { value: "", label: "無" },
            ...(users ?? []).map((user) => ({
              value: user._id,
              label: user.name,
            })),
          ]}
          disabled={isSubmitting}
        />

        <div className="flex items-end justify-end gap-3">
          <Button
            type="button"
            variant="ghost"
            onClick={onClose}
            disabled={isSubmitting}
          >
            取消
          </Button>
          <Button
            type="submit"
            disabled={!formData.name.trim() || isSubmitting}
            isLoading={isSubmitting}
          >
            建立任務
          </Button>
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-3 text-sm text-error">
          {error}
        </p>
      )}
    </form>
  );
}
