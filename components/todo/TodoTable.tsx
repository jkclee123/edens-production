import { useState } from "react";
import { useQuery } from "@/lib/data";
import { TodoWithMeta } from "@/lib/types/todos";
import { TodoRow } from "./TodoRow";

interface TodoTableProps {
  todos: TodoWithMeta[];
}

export function TodoTable({ todos }: TodoTableProps) {
  const users = useQuery("users.list", {});
  const [editingOrder, setEditingOrder] = useState<Map<string, number>>();
  // Keep the focused native picker in place when a reminder save reorders rows.
  const orderedTodos = editingOrder
    ? todos.toSorted(
        (a, b) =>
          (editingOrder.get(a._id) ?? editingOrder.size) -
          (editingOrder.get(b._id) ?? editingOrder.size)
      )
    : todos;

  return (
    <div className="@container overflow-x-auto">
      {/* The old percentage columns shared 72 parts on mobile and 101 on desktop.
          Base their widths on the scrollport so the wider reminder cannot expand them. */}
      <table
        className="table-fixed text-sm lg:text-base
          [--todo-unit:calc(max(36rem,100cqw)/72)]
          [--todo-front-unit:min(var(--todo-unit),calc((100cqw-2px)/47))]
          [--todo-reminder:max(9rem,calc(13*var(--todo-unit)))]
          w-[calc(47*var(--todo-front-unit)+12*var(--todo-unit)+var(--todo-reminder))]
          lg:[--todo-unit:calc(100cqw/101)]
          lg:[--todo-front-unit:var(--todo-unit)]
          lg:[--todo-reminder:max(9rem,calc(12*var(--todo-unit)))]
          lg:w-[calc(89*var(--todo-unit)+var(--todo-reminder))]"
      >
        <colgroup>
          <col className="w-[calc(2*var(--todo-front-unit))]" />
          <col className="w-[calc(12*var(--todo-front-unit))] lg:w-[calc(26*var(--todo-front-unit))]" />
          <col className="w-[calc(12*var(--todo-front-unit))] lg:w-[calc(21*var(--todo-front-unit))]" />
          <col className="w-[calc(7*var(--todo-front-unit))] lg:w-[calc(6*var(--todo-front-unit))]" />
          <col className="w-[calc(6*var(--todo-front-unit))] lg:w-[calc(10*var(--todo-front-unit))]" />
          <col className="w-[calc(8*var(--todo-front-unit))] lg:w-[calc(10*var(--todo-front-unit))]" />
          <col className="w-[calc(10*var(--todo-unit))] lg:w-[calc(12*var(--todo-unit))]" />
          <col />
          <col className="w-[calc(2*var(--todo-unit))]" />
        </colgroup>
        <thead className="border-b border-border bg-surface">
          <tr className="text-left text-sm lg:text-base font-bold tracking-wider text-text-muted">
            <th className="px-0 py-2"></th>
            <th className="px-1 py-2 whitespace-nowrap">任務名稱</th>
            <th className="px-1 py-2 whitespace-nowrap">備註</th>
            <th className="px-1 py-2 whitespace-nowrap">相片</th>
            <th className="px-1.5 py-2 text-center whitespace-nowrap">狀態</th>
            <th className="px-1 py-2 whitespace-nowrap">優先</th>
            <th className="px-1 py-2 whitespace-nowrap">負責人</th>
            <th className="px-1 py-2">提醒</th>
            <th className="px-1 py-2"></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {orderedTodos.map((todo) => (
            <TodoRow
              key={todo._id}
              todo={todo}
              users={users ?? []}
              onReminderFocusChange={(focused) =>
                setEditingOrder(
                  focused
                    ? new Map(todos.map(({ _id }, index) => [_id, index]))
                    : undefined
                )
              }
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}
