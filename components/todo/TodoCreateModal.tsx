
import { useState, useEffect, useId, useRef } from "react";
import { useMutation, useQuery } from "@/lib/data";
import { Dialog, Button, Input, Select } from "@/components/ui";
import { useUserEmail } from "@/lib/hooks/useUserEmail";
import {
  TodoStatus,
  TodoPriority,
  TodoPriorityLabels,
  DEFAULT_REMINDER_TIME,
  inputValueToReminderDate,
} from "@/lib/types/todos";

interface TodoCreateModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function TodoCreateModal({ isOpen, onClose }: TodoCreateModalProps) {
  const createTodo = useMutation("todos.create");
  const userEmail = useUserEmail();
  const users = useQuery("users.list", {});
  const reminderDateId = useId();

  const [formData, setFormData] = useState<{
    name: string;
    remarks: string;
    reminderDate: string;
    reminderTime: string;
    assigneeId: string;
    priority: TodoPriority | "";
  }>({
    name: "",
    remarks: "",
    reminderDate: "",
    reminderTime: DEFAULT_REMINDER_TIME,
    assigneeId: "",
    priority: TodoPriority.URGENT,
  });
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const userTouchedAssigneeRef = useRef(false);

  useEffect(() => {
    if (isOpen) {
      setFormData({
        name: "",
        remarks: "",
        reminderDate: "",
        reminderTime: DEFAULT_REMINDER_TIME,
        assigneeId: "",
        priority: TodoPriority.URGENT,
      });
      userTouchedAssigneeRef.current = false;
      setError(null);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !users || !userEmail) return;
    if (userTouchedAssigneeRef.current) return;
    const selfUser = users.find((u) => u.normalizedEmail === userEmail);
    if (selfUser) {
      setFormData((prev) =>
        prev.assigneeId === selfUser._id
          ? prev
          : { ...prev, assigneeId: selfUser._id }
      );
    }
  }, [isOpen, users, userEmail]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedName = formData.name.trim();
    if (!trimmedName) {
      setError("任務名稱不能為空");
      return;
    }

    const reminderDate = inputValueToReminderDate(formData.reminderDate);
    if (formData.reminderDate && reminderDate === undefined) {
      setError("請輸入有效的提醒日期");
      return;
    }

    setIsSubmitting(true);
    try {
      await createTodo({
        name: trimmedName,
        status: TodoStatus.NOT_STARTED,
        remarks: formData.remarks.trim() || undefined,
        ...(reminderDate === undefined
          ? {}
          : { reminderDate, reminderTime: formData.reminderTime }),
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
    <Dialog isOpen={isOpen} onClose={onClose} title="新增任務">
      <form onSubmit={handleSubmit} className="space-y-4 min-w-0">
        <Input
          label="任務名稱 *"
          value={formData.name}
          onChange={(e) => setFormData({ ...formData, name: e.target.value })}
          placeholder="輸入任務名稱"
          disabled={isSubmitting}
        />

        <div>
          <div className="mb-1.5 flex items-center justify-between text-sm font-medium">
            <label htmlFor={reminderDateId}>提醒日期</label>
            {formData.reminderDate && (
              <button
                type="button"
                className="-my-1.5 rounded px-2 py-1.5 text-red-400 hover:bg-error/10"
                disabled={isSubmitting}
                onClick={() =>
                  setFormData({
                    ...formData,
                    reminderDate: "",
                    reminderTime: DEFAULT_REMINDER_TIME,
                  })
                }
              >
                清除提醒
              </button>
            )}
          </div>
          <Input
            id={reminderDateId}
            type="date"
            value={formData.reminderDate}
            onChange={(e) =>
              setFormData({ ...formData, reminderDate: e.target.value })
            }
            disabled={isSubmitting}
            className="min-h-11 min-w-0 max-w-full scheme-dark max-sm:appearance-none max-sm:text-base"
          />
        </div>

        {formData.reminderDate && (
          <Input
            label="提醒時間（香港時間）"
            type="time"
            step={60}
            value={formData.reminderTime}
            onChange={(e) =>
              setFormData({ ...formData, reminderTime: e.target.value })
            }
            disabled={isSubmitting}
            required
            className="min-h-11 min-w-0 max-w-full scheme-dark max-sm:appearance-none max-sm:text-base"
          />
        )}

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

        {error && <p className="text-sm text-error animate-fade-in">{error}</p>}

        <div className="flex justify-end gap-3 pt-2">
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
      </form>
    </Dialog>
  );
}
